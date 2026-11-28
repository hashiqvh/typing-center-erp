import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  normalizeDomain,
  generateTenantSlug,
  checkDomainDns,
  lookupDomain,
  requestHostname,
} from "../src/lib/domains";
import { db, scoped } from "../src/lib/db";

test("domain normalization rejects URLs, local addresses, IPs and wildcard claims", () => {
  assert.equal(normalizeDomain(" ERP.Company.COM. "), "erp.company.com");
  assert.equal(normalizeDomain("erp.bücher.de"), "erp.xn--bcher-kva.de");
  for (const host of [
    "localhost",
    "127.0.0.1",
    "192.168.1.1",
    "[::1]",
    "*.company.com",
    "https://company.com",
    "company.com/path",
    "company.com:443",
    "company.com@attacker.com",
    "a.local",
    "a..com",
    "-a.com",
    "a.com\nb.com",
    "a.com?x",
    "a.com#x",
  ]) {
    assert.throws(() => normalizeDomain(host), host);
  }
  assert.equal(requestHostname("ERP.Company.COM:3000"), "erp.company.com");
  assert.throws(() => requestHostname("company.com@attacker.com"));
  const a = generateTenantSlug("Al Noor Typing Center");
  assert.match(a, /^al-noor-typing-center-[a-f0-9]{12}$/);
  assert.notEqual(generateTenantSlug("Al Noor Typing Center"), a);
  assert.match(generateTenantSlug("مركز النور"), /^business-[a-f0-9]{12}$/);
  assert.ok(generateTenantSlug("a".repeat(100)).length <= 60);
});

test("DNS verification requires matching ownership plus exclusive server routing", async () => {
  const resolver = {
    resolveTxt: async () => [["counter-verification=", "secret"]],
    resolve4: async () => ["203.0.113.10"],
    resolve6: async () => [] as string[],
  };
  await checkDomainDns("erp.company.com", "secret", resolver, "203.0.113.10");
  await assert.rejects(
    checkDomainDns("erp.company.com", "wrong", resolver, "203.0.113.10"),
    /TXT/,
  );
  await assert.rejects(
    checkDomainDns(
      "erp.company.com",
      "secret",
      { ...resolver, resolve4: async () => ["203.0.113.10", "127.0.0.1"] },
      "203.0.113.10",
    ),
    /Routing/,
  );
  await assert.rejects(
    checkDomainDns(
      "erp.company.com",
      "secret",
      { ...resolver, resolve6: async () => ["::1"] },
      "203.0.113.10",
    ),
    /Routing/,
  );
  await assert.rejects(
    checkDomainDns(
      "erp.company.com",
      "secret",
      { ...resolver, resolve4: async () => [] },
      "203.0.113.10",
    ),
    /Routing/,
  );
  await assert.rejects(
    checkDomainDns("erp.company.com", "secret", resolver, ""),
    /not configured/,
  );
});

test("domain RLS and routing hide pending, expired, disconnected and suspended domains", async () => {
  const root = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DIRECT_DATABASE_URL,
    }),
  });
  const suffix = randomUUID();
  const plan = await root.plan.create({
    data: {
      name: `domain-${suffix}`,
      monthlyPrice: 1,
      maxBranches: 1,
      maxUsers: 1,
      storageMb: 1,
    },
  });
  const tenant = await root.tenant.create({
    data: {
      name: "Domain test",
      slug: `domain-${suffix}`,
      planId: plan.id,
      renewsAt: new Date(Date.now() + 86400000),
    },
  });
  const hostname = `domain-${suffix}.example.com`;
  try {
    await root.tenantDomain.create({
      data: {
        tenantId: tenant.id,
        hostname,
        verificationToken: "private-token",
      },
    });
    assert.equal(await lookupDomain(hostname), null);
    await scoped("tenant-user", tenant.id, false, async (tx) => {
      assert.equal(await tx.tenantDomain.count(), 0);
      assert.equal(
        (await tx.tenantDomain.deleteMany({ where: { tenantId: tenant.id } }))
          .count,
        0,
      );
    });
    await root.tenantDomain.update({
      where: { tenantId: tenant.id },
      data: {
        verifiedAt: new Date(),
        verifiedUntil: new Date(Date.now() + 86400000),
      },
    });
    assert.deepEqual(await lookupDomain(hostname), {
      tenantId: tenant.id,
      name: "Domain test",
    });
    assert.equal(await lookupDomain(`${hostname}' OR 1=1 --`), null);
    await root.tenant.update({
      where: { id: tenant.id },
      data: { status: "suspended" },
    });
    assert.equal(await lookupDomain(hostname), null);
    await root.tenant.update({
      where: { id: tenant.id },
      data: { status: "active" },
    });
    await root.tenantDomain.update({
      where: { tenantId: tenant.id },
      data: { verifiedUntil: new Date(0) },
    });
    assert.equal(await lookupDomain(hostname), null);
    await root.tenantDomain.delete({ where: { tenantId: tenant.id } });
    assert.equal(await lookupDomain(hostname), null);
  } finally {
    await root.tenant.delete({ where: { id: tenant.id } });
    await root.plan.delete({ where: { id: plan.id } });
    await root.$disconnect();
    await db.$disconnect();
  }
});
