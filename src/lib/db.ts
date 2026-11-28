import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, Prisma } from "@prisma/client";
const globalDb = globalThis as unknown as { prisma?: PrismaClient };
export const db =
  globalDb.prisma ??
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
if (process.env.NODE_ENV !== "production") globalDb.prisma = db;
export type Tx = Prisma.TransactionClient;
let runtimeChecked: Promise<void> | undefined;
export function checkRuntimeRole() {
  return (runtimeChecked ??= (async () => {
    const roles = await db.$queryRaw<
      { rolsuper: boolean; rolbypassrls: boolean; owns_tenant: boolean }[]
    >`SELECT r.rolsuper,r.rolbypassrls,EXISTS(SELECT 1 FROM pg_class c WHERE c.relname='Tenant' AND c.relowner=r.oid) AS owns_tenant FROM pg_roles r WHERE r.rolname=current_user`;
    if (
      !roles[0] ||
      roles[0].rolsuper ||
      roles[0].rolbypassrls ||
      roles[0].owns_tenant
    )
      throw new Error(
        "Unsafe runtime database role. Use a non-owner NOSUPERUSER NOBYPASSRLS account.",
      );
  })());
}
export async function scoped<T>(
  userId: string,
  tenantId: string,
  platform: boolean,
  fn: (tx: Tx) => Promise<T>,
) {
  await checkRuntimeRole();
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id',${userId},true), set_config('app.tenant_id',${tenantId},true), set_config('app.platform',${platform ? "true" : "false"},true)`;
      return fn(tx);
    },
    { isolationLevel: "Serializable", timeout: 15000 },
  );
}
export async function audit(
  tx: Tx,
  actorId: string,
  tenantId: string | null,
  action: string,
  detail: string,
) {
  await tx.audit.create({ data: { actorId, tenantId, action, detail } });
}
