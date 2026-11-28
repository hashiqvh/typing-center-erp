import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, scoped, type Tx } from "./db";
import { digest, token } from "./crypto";
import { can, writable, type Permission } from "./permissions";
import { requestDomain } from "./request-domain";
export async function session() {
  const raw = (await cookies()).get("erp_session")?.value;
  if (!raw) return null;
  const s = await db.session.findUnique({
    where: { id: digest(raw) },
    include: { user: true },
  });
  if (!s || s.expiresAt <= new Date()) return null;
  const domain = await requestDomain();
  if (domain) {
    if (s.user.platform) return null;
    const member = await scoped(s.userId, domain.tenantId, false, (tx) =>
      tx.membership.findUnique({
        where: {
          tenantId_userId: { tenantId: domain.tenantId, userId: s.userId },
        },
      }),
    );
    if (!member?.active) return null;
  }
  return s;
}
export async function requireUser() {
  const s = await session();
  if (!s) redirect("/login");
  if (s.user.platform && !s.mfa && !(s.mfaSkipped && !s.user.totpEnabled))
    redirect("/mfa");
  return s.user;
}
export async function requirePlatform() {
  if (await requestDomain()) throw new Error("Use the main platform domain");
  const u = await requireUser();
  if (!u.platform) throw new Error("Platform access required");
  return u;
}
export async function newSession(
  userId: string,
  mfa = false,
  mfaSkipped = false,
) {
  const raw = token();
  await db.session.create({
    data: {
      id: digest(raw),
      userId,
      mfa,
      mfaSkipped,
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 12),
    },
  });
  (await cookies()).set("erp_session", raw, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 43200,
  });
}
export async function tenantAccess<T>(
  tenantId: string,
  permission: Permission,
  write: boolean,
  fn: (tx: Tx, ctx: Awaited<ReturnType<typeof getContext>>) => Promise<T>,
) {
  const domain = await requestDomain();
  if (domain && domain.tenantId !== tenantId)
    throw new Error("Business does not match this domain");
  const user = await requireUser();
  if (user.platform) throw new Error("Use the platform portal");
  return scoped(user.id, tenantId, false, async (tx) => {
    const ctx = await getContext(tx, user.id, tenantId);
    if (!can(ctx.role, permission))
      throw new Error("You do not have permission for this action");
    if (write && !writable(ctx.tenant))
      throw new Error("Subscription expired. This workspace is read-only.");
    return fn(tx, ctx);
  });
}
async function getContext(tx: Tx, userId: string, tenantId: string) {
  const member = await tx.membership.findUnique({
    where: { tenantId_userId: { tenantId, userId } },
    include: { role: true },
  });
  if (!member?.active) throw new Error("Workspace access denied");
  const tenant = await tx.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    include: { plan: true },
  });
  if (tenant.status === "suspended")
    throw new Error("This workspace is suspended. Contact the platform owner.");
  return { member, role: member.role, tenant, userId };
}
export async function rateLimit(key: string, limit = 8) {
  const id = digest(key);
  const now = new Date();
  const result = await db.rateLimit.upsert({
    where: { id },
    create: { id, count: 1, resetsAt: new Date(Date.now() + 15 * 60 * 1000) },
    update: { count: { increment: 1 } },
  });
  if (result.resetsAt < now) {
    await db.rateLimit.update({
      where: { id },
      data: { count: 1, resetsAt: new Date(Date.now() + 15 * 60 * 1000) },
    });
    return;
  }
  if (result.count > limit)
    throw new Error("Too many attempts. Try again in 15 minutes.");
}

export type TenantContext = Awaited<ReturnType<typeof getContext>>;
