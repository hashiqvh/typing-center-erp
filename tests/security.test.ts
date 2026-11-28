import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { randomUUID } from "node:crypto";
import { db, scoped, audit } from "../src/lib/db";
import {
  hashPassword,
  verifyPassword,
  encrypt,
  decrypt,
  token,
  digest,
} from "../src/lib/crypto";
import { can, writable, validColor } from "../src/lib/permissions";

test("password hashes are salted and reject incorrect credentials", () => {
  const a = hashPassword("a-long-password"),
    b = hashPassword("a-long-password");
  assert.notEqual(a, b);
  assert(verifyPassword("a-long-password", a));
  assert(!verifyPassword("wrong", a));
});
test("MFA secrets encrypt with authenticated encryption", () => {
  const s = encrypt("secret");
  assert(!s.includes("secret"));
  assert.equal(decrypt(s), "secret");
  assert.throws(() => decrypt(s.slice(0, -4) + "AAAA"));
});
test("permissions and subscription gates default to deny", () => {
  assert(!can({ owner: false, permissions: [] }, "users.manage"));
  assert(can({ owner: true, permissions: [] }, "users.manage"));
  assert(!writable({ status: "active", renewsAt: new Date(0) }));
  assert(
    !writable({ status: "suspended", renewsAt: new Date(Date.now() + 99999) }),
  );
  assert(validColor("#0f766e"));
  assert(!validColor("red;display:none"));
});
test("PostgreSQL isolation, role constraints, append-only audit, and invitation routing", async () => {
  const suffix = randomUUID();
  let ta = "",
    tb = "",
    branchA = "",
    roleB = "",
    userId = "";
  try {
    const flags = await db.$queryRaw<
      { rolsuper: boolean; rolbypassrls: boolean }[]
    >`SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`;
    assert.equal(flags[0].rolsuper, false);
    assert.equal(flags[0].rolbypassrls, false);
    await scoped("test", "", true, async (tx) => {
      const plan = await tx.plan.create({
        data: {
          name: `test-${suffix}`,
          monthlyPrice: 10,
          maxBranches: 2,
          maxUsers: 2,
          storageMb: 10,
        },
      });
      const a = await tx.tenant.create({
        data: {
          name: "Test A",
          slug: `test-a-${suffix}`,
          planId: plan.id,
          renewsAt: new Date(Date.now() + 999999),
        },
      });
      ta = a.id;
      const b = await tx.tenant.create({
        data: {
          name: "Test B",
          slug: `test-b-${suffix}`,
          planId: plan.id,
          renewsAt: new Date(Date.now() + 999999),
        },
      });
      tb = b.id;
      branchA = (
        await tx.branch.create({
          data: { tenantId: ta, name: "Branch A", code: "A" },
        })
      ).id;
      await tx.branch.create({
        data: { tenantId: tb, name: "Branch B", code: "B" },
      });
      roleB = (
        await tx.role.create({
          data: { tenantId: tb, name: "Other role", permissions: [] },
        })
      ).id;
      const roleA = await tx.role.create({
        data: { tenantId: ta, name: "Owner", owner: true, permissions: [] },
      });
      userId = (
        await tx.user.create({
          data: {
            name: "Test",
            email: `${suffix}@example.test`,
            password: hashPassword(token()),
          },
        })
      ).id;
      await tx.membership.create({
        data: { tenantId: ta, userId, roleId: roleA.id, branchIds: [branchA] },
      });
    });
    assert.equal(
      await db.branch.count(),
      0,
      "unscoped connections cannot read tenant data",
    );
    await scoped(userId, ta, false, async (tx) => {
      assert.equal(await tx.branch.count(), 1);
      assert.equal(
        await tx.branch.findFirst({ where: { tenantId: tb } }),
        null,
      );
      assert.equal(await tx.tenant.findUnique({ where: { id: tb } }), null);
    });
    await assert.rejects(
      scoped(userId, ta, false, (tx) =>
        tx.branch.create({
          data: { tenantId: tb, name: "Attack", code: "ATTACK" },
        }),
      ),
    );
    await assert.rejects(
      scoped(userId, ta, false, (tx) =>
        tx.membership.update({
          where: { tenantId_userId: { tenantId: ta, userId } },
          data: { roleId: roleB },
        }),
      ),
    );
    await scoped(userId, ta, false, (tx) =>
      audit(tx, userId, ta, "test.event", "Audit is append-only"),
    );
    await assert.rejects(
      scoped(userId, ta, false, (tx) =>
        tx.audit.deleteMany({ where: { tenantId: ta } }),
      ),
    );
    const raw = token();
    await scoped(userId, tb, true, (tx) =>
      tx.invitation.create({
        data: {
          tenantId: tb,
          roleId: roleB,
          email: `invite-${suffix}@example.test`,
          branchIds: [],
          tokenHash: digest(raw),
          expiresAt: new Date(Date.now() + 99999),
        },
      }),
    );
    assert.equal(
      (
        await db.$queryRaw<
          { tenantId: string }[]
        >`SELECT * FROM lookup_invitation(${digest(raw)})`
      )[0].tenantId,
      tb,
    );
    assert.equal(
      (
        await db.$queryRaw<
          unknown[]
        >`SELECT * FROM lookup_invitation(${digest("wrong")})`
      ).length,
      0,
    );
    await scoped(userId, tb, true, (tx) =>
      tx.invitation.update({
        where: { tokenHash: digest(raw) },
        data: { acceptedAt: new Date() },
      }),
    );
    assert.equal(
      (
        await db.$queryRaw<
          unknown[]
        >`SELECT * FROM lookup_invitation(${digest(raw)})`
      ).length,
      0,
    );
  } finally {
    const admin = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: process.env.DIRECT_DATABASE_URL,
      }),
    });
    await admin.$transaction(async (tx) => {
      await tx.audit.deleteMany({ where: { tenantId: { in: [ta, tb] } } });
      await tx.invitation.deleteMany({ where: { tenantId: { in: [ta, tb] } } });
      await tx.membership.deleteMany({ where: { tenantId: { in: [ta, tb] } } });
      await tx.role.deleteMany({ where: { tenantId: { in: [ta, tb] } } });
      await tx.branch.deleteMany({ where: { tenantId: { in: [ta, tb] } } });
      await tx.tenant.deleteMany({ where: { id: { in: [ta, tb] } } });
      await tx.plan.deleteMany({ where: { name: `test-${suffix}` } });
      if (userId) await tx.user.delete({ where: { id: userId } });
    });
    await admin.$disconnect();
    await db.$disconnect();
  }
});
