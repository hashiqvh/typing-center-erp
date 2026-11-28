"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlatform, rateLimit } from "@/lib/auth";
import { scoped, audit } from "@/lib/db";
import { token } from "@/lib/crypto";
import { normalizeDomain, verifyTenantDomain } from "@/lib/domains";
import type { Result } from "./auth-actions";

export async function manageDomain(_: Result, form: FormData): Promise<Result> {
  try {
    const user = await requirePlatform();
    const tenantId = z.string().min(1).max(100).parse(form.get("tenantId"));
    const operation = z
      .enum(["save", "verify", "disconnect"])
      .parse(form.get("operation"));
    if (operation === "verify") {
      await rateLimit(`domain-verify:${tenantId}`, 10);
      await verifyTenantDomain(user.id, tenantId);
    } else {
      await scoped(user.id, "", true, async (tx) => {
        await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
        if (operation === "disconnect") {
          await tx.tenantDomain.deleteMany({ where: { tenantId } });
        } else {
          const hostname = normalizeDomain(String(form.get("hostname") ?? ""));
          const existing = await tx.tenantDomain.findUnique({
            where: { tenantId },
          });
          if (existing?.hostname === hostname) return;
          await tx.tenantDomain.upsert({
            where: { tenantId },
            create: { tenantId, hostname, verificationToken: token() },
            update: {
              hostname,
              verificationToken: token(),
              verifiedAt: null,
              verifiedUntil: null,
              lastCheckedAt: null,
              lastError: null,
            },
          });
        }
        await audit(
          tx,
          user.id,
          null,
          `platform.domain.${operation}`,
          tenantId,
        );
      });
    }
    revalidatePath("/platform");
    return {
      success:
        operation === "verify"
          ? "DNS verified. Open the domain to provision its HTTPS certificate; the first visit may take a few seconds."
          : operation === "disconnect"
            ? "Domain disconnected. The main ERP login remains available."
            : "Domain saved. Add the DNS records below, then verify the connection.",
    };
  } catch (e) {
    revalidatePath("/platform");
    if (e && typeof e === "object" && "code" in e && e.code === "P2002")
      return { error: "This domain is already connected to another tenant." };
    return {
      error: e instanceof Error ? e.message : "Unable to update domain.",
    };
  }
}
