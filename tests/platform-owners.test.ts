import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { db, scoped } from "../src/lib/db";
import { createOwnerLogin, manageOwnerLogin } from "../src/lib/platform-owners";
import { verifyPassword, hashPassword } from "../src/lib/crypto";

test("direct owner provisioning protects existing users and password resets revoke sessions and reset links", async () => {
  const root = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DIRECT_DATABASE_URL,
    }),
  });
  const suffix = randomUUID();
  const plan = await root.plan.create({
    data: {
      name: `owner-${suffix}`,
      monthlyPrice: 1,
      maxBranches: 1,
      maxUsers: 2,
      storageMb: 1,
    },
  });
  const tenant = await root.tenant.create({
    data: {
      name: "Owner test",
      slug: suffix,
      planId: plan.id,
      renewsAt: new Date(Date.now() + 86400000),
    },
  });
  const branch = await root.branch.create({
    data: { tenantId: tenant.id, name: "Main", code: "MAIN" },
  });
  const role = await root.role.create({
    data: { tenantId: tenant.id, name: "Owner", owner: true, permissions: [] },
  });
  const existing = await root.user.create({
    data: {
      name: "Existing",
      email: `existing-${suffix}@example.test`,
      password: hashPassword("Existing-secret-123"),
    },
  });
  let ownerId = "";
  try {
    const form = new FormData();
    form.set("email", existing.email);
    form.set("ownerName", "New owner");
    form.set("password", "Owner-secret-123");
    await assert.rejects(
      scoped("test-platform", "", true, (tx) =>
        createOwnerLogin(tx, tenant.id, form),
      ),
      /already has an account/,
    );
    assert.equal(
      (await root.user.findUniqueOrThrow({ where: { id: existing.id } }))
        .password,
      existing.password,
    );
    form.set("email", `owner-${suffix}@example.test`);
    const owner = await scoped("test-platform", "", true, (tx) =>
      createOwnerLogin(tx, tenant.id, form),
    );
    ownerId = owner.id;
    assert.notEqual(owner.password, "Owner-secret-123");
    assert(verifyPassword("Owner-secret-123", owner.password));
    const member = await root.membership.findUniqueOrThrow({
      where: { tenantId_userId: { tenantId: tenant.id, userId: owner.id } },
    });
    assert.deepEqual(member.branchIds, [branch.id]);
    await root.session.create({
      data: {
        id: `session-${suffix}`,
        userId: owner.id,
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    await root.authToken.create({
      data: {
        id: `reset-${suffix}`,
        userId: owner.id,
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    await assert.rejects(
      scoped("test-platform", "", true, (tx) =>
        manageOwnerLogin(
          tx,
          "wrong-tenant",
          member.id,
          "password",
          "New-secret-123",
        ),
      ),
    );
    await assert.rejects(
      scoped("test-platform", "", true, (tx) =>
        manageOwnerLogin(tx, tenant.id, member.id, "password", "short"),
      ),
    );
    await scoped("test-platform", "", true, (tx) =>
      manageOwnerLogin(tx, tenant.id, member.id, "password", "New-secret-123"),
    );
    assert(
      verifyPassword(
        "New-secret-123",
        (await root.user.findUniqueOrThrow({ where: { id: owner.id } }))
          .password,
      ),
    );
    assert.equal(await root.session.count({ where: { userId: owner.id } }), 0);
    assert.equal(
      await root.authToken.count({ where: { userId: owner.id } }),
      0,
    );
    await scoped("test-platform", "", true, (tx) =>
      manageOwnerLogin(tx, tenant.id, member.id, "disable"),
    );
    assert.equal(
      (await root.membership.findUniqueOrThrow({ where: { id: member.id } }))
        .active,
      false,
    );
    await scoped("test-platform", "", true, (tx) =>
      manageOwnerLogin(tx, tenant.id, member.id, "enable"),
    );
    assert.equal(
      (await root.membership.findUniqueOrThrow({ where: { id: member.id } }))
        .active,
      true,
    );
  } finally {
    await root.membership.deleteMany({ where: { tenantId: tenant.id } });
    await root.role.delete({ where: { id: role.id } });
    await root.branch.delete({ where: { id: branch.id } });
    await root.tenant.delete({ where: { id: tenant.id } });
    await root.plan.delete({ where: { id: plan.id } });
    await root.authToken.deleteMany({
      where: { userId: { in: [ownerId, existing.id] } },
    });
    await root.user.deleteMany({
      where: { id: { in: [ownerId, existing.id] } },
    });
    await root.$disconnect();
    await db.$disconnect();
  }
});
