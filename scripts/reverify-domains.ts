import "dotenv/config";
import { db, scoped } from "../src/lib/db";
import { verifyTenantDomain } from "../src/lib/domains";

async function main() {
  const domains = await scoped("domain-maintenance", "", true, (tx) =>
    tx.tenantDomain.findMany({
      where: { verifiedAt: { not: null } },
      select: { tenantId: true, hostname: true },
    }),
  );
  let failures = 0;
  for (const domain of domains) {
    try {
      await verifyTenantDomain("domain-maintenance", domain.tenantId);
    } catch {
      failures++;
      console.error(`Domain verification failed: ${domain.hostname}`);
    }
  }
  console.log(`Rechecked ${domains.length} domains; ${failures} failed.`);
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
