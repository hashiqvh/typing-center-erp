import { domainToASCII } from "node:url";
import { isIP } from "node:net";
import { Resolver } from "node:dns/promises";
import { randomBytes } from "node:crypto";
import { db, scoped, audit } from "./db";

export function platformHostname() {
  return new URL(process.env.APP_URL ?? "http://localhost:3000").hostname;
}

export function normalizeDomain(value: string) {
  if (/[\s/:@?#\\%]/.test(value.trim()))
    throw new Error("Enter only a domain name, without a URL, port or path.");
  const host = domainToASCII(value.trim().toLowerCase().replace(/\.$/, ""));
  const labels = host.split(".");
  if (
    !host ||
    host.length > 253 ||
    isIP(host) ||
    labels.length < 2 ||
    !labels.every((label) =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
    ) ||
    /\.(localhost|local|internal|test|invalid|example)$/.test(host) ||
    !/[a-z]/.test(labels.at(-1)!) ||
    host === platformHostname()
  )
    throw new Error(
      "Enter a public domain such as erp.yourcompany.com, without https://, a port or a path.",
    );
  return host;
}

export function generateTenantSlug(name: string) {
  const base =
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 47)
      .replace(/-+$/g, "") || "business";
  return `${base}-${randomBytes(6).toString("hex")}`;
}

export type PublicDomain = { tenantId: string; name: string };
export async function lookupDomain(
  hostname: string,
): Promise<PublicDomain | null> {
  const rows = await db.$queryRaw<
    PublicDomain[]
  >`SELECT * FROM lookup_tenant_domain(${hostname})`;
  return rows[0] ?? null;
}

export function isPlatformHost(host: string) {
  return (
    host === platformHostname() ||
    (process.env.NODE_ENV !== "production" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(host))
  );
}

export function requestHostname(raw: string | null) {
  if (!raw || /[\s/@\\,#?]/.test(raw)) throw new Error("Invalid host");
  const url = new URL(`http://${raw}`);
  return url.hostname.toLowerCase().replace(/\.$/, "");
}

// No HTTP fetches to customer hosts: verification uses DNS only.
export async function checkDomainDns(
  hostname: string,
  verificationToken: string,
  resolver: {
    resolveTxt(host: string): Promise<string[][]>;
    resolve4(host: string): Promise<string[]>;
    resolve6(host: string): Promise<string[]>;
  } = new Resolver({ timeout: 3000, tries: 2 }),
  ipv4 = process.env.CUSTOM_DOMAIN_IPV4 ?? "",
) {
  if (!isIP(ipv4) || isIP(ipv4) !== 4)
    throw new Error("Custom domain routing is not configured on this server.");
  const records = await resolver.resolveTxt(`_counter-verify.${hostname}`);
  if (
    !records.some(
      (parts) => parts.join("") === `counter-verification=${verificationToken}`,
    )
  )
    throw new Error(
      "TXT ownership record is missing or does not match. Check the record and allow time for DNS propagation.",
    );
  const noData = (error: NodeJS.ErrnoException): string[] => {
    if (error.code === "ENODATA" || error.code === "ENOTFOUND") return [];
    throw error;
  };
  const [v4, v6] = await Promise.all([
    resolver.resolve4(hostname).catch(noData),
    resolver.resolve6(hostname).catch(noData),
  ]);
  if (!v4.length || v4.some((ip) => ip !== ipv4) || v6.length)
    throw new Error(
      "Routing does not match this server. Set the CNAME or A record shown below, remove other A/AAAA records, and disable DNS proxying.",
    );
}

export async function verifyTenantDomain(actorId: string, tenantId: string) {
  const domain = await scoped(actorId, "", true, (tx) =>
    tx.tenantDomain.findUniqueOrThrow({ where: { tenantId } }),
  );
  let error: string | null = null;
  try {
    await checkDomainDns(domain.hostname, domain.verificationToken);
  } catch (e) {
    error =
      e instanceof Error
        ? e.message
        : "DNS verification failed. Try again later.";
    if (/query|ENOTFOUND|ENODATA|ETIMEOUT|ESERVFAIL/.test(error))
      error =
        "DNS records could not be verified. Check both records and try again after DNS propagation.";
  }
  const checkedAt = new Date();
  await scoped(actorId, "", true, async (tx) => {
    // A concurrent replacement/disconnect must never activate an unverified hostname.
    const updated = await tx.tenantDomain.updateMany({
      where: {
        id: domain.id,
        hostname: domain.hostname,
        verificationToken: domain.verificationToken,
      },
      data: {
        lastCheckedAt: checkedAt,
        lastError: error,
        verifiedAt: error ? domain.verifiedAt : checkedAt,
        verifiedUntil: error ? null : new Date(Date.now() + 7 * 86400000),
      },
    });
    if (!updated.count)
      throw new Error("Domain changed during verification. Try again.");
    await audit(
      tx,
      actorId,
      null,
      error ? "platform.domain.failed" : "platform.domain.verified",
      domain.hostname,
    );
  });
  if (error) throw new Error(error);
}
