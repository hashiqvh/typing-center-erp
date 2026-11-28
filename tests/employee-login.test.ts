import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { db, scoped } from "../src/lib/db";
import { saveEmployeeLogin } from "../src/lib/employee-login";
import { verifyPassword, hashPassword } from "../src/lib/crypto";
import type { TenantContext } from "../src/lib/auth";

test("employee logins enforce branch, role, quota, identity and session boundaries", async () => {
  const root = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DIRECT_DATABASE_URL,
    }),
  });
  const suffix = randomUUID();
  const plan = await root.plan.create({
    data: {
      name: suffix,
      monthlyPrice: 1,
      maxBranches: 2,
      maxUsers: 2,
      storageMb: 1,
    },
  });
  const tenant = await root.tenant.create({
    data: {
      name: suffix,
      slug: suffix,
      planId: plan.id,
      renewsAt: new Date(Date.now() + 86400000),
    },
    include: { plan: true },
  });
  const branch = await root.branch.create({
    data: { tenantId: tenant.id, name: "Main", code: "MAIN" },
  });
  const other = await root.branch.create({
    data: { tenantId: tenant.id, name: "Other", code: "OTHER" },
  });
  const ownerRole = await root.role.create({
    data: { tenantId: tenant.id, name: "Owner", owner: true, permissions: [] },
  });
  const staffRole = await root.role.create({
    data: {
      tenantId: tenant.id,
      name: "Staff",
      permissions: ["dashboard.view"],
    },
  });
  const owner = await root.user.create({
    data: {
      email: `owner-${suffix}@example.test`,
      name: "Owner",
      password: hashPassword("Owner-password-123"),
    },
  });
  const member = await root.membership.create({
    data: {
      tenantId: tenant.id,
      userId: owner.id,
      roleId: ownerRole.id,
      branchIds: [branch.id],
    },
  });
  const employee = await root.employee.create({
    data: {
      tenantId: tenant.id,
      branchId: branch.id,
      name: "Staff",
      staffNumber: "S1",
      jobTitle: "Typist",
    },
  });
  const ctx = {
    userId: owner.id,
    tenant,
    member: { ...member, role: ownerRole },
    role: ownerRole,
  } as TenantContext;
  const f = new FormData();
  Object.entries({
    id: employee.id,
    loginEmail: `staff-${suffix}@example.test`,
    password: "Staff-password-123",
    roleId: staffRole.id,
    active: "true",
    branchIds: branch.id,
  }).forEach(([k, v]) => f.set(k, v));
  const run = (context = ctx) =>
    scoped(owner.id, tenant.id, false, (tx) =>
      saveEmployeeLogin(tx, context, f),
    );
  try {
    await assert.rejects(
      run({ ...ctx, role: { ...staffRole, permissions: [] } }),
      /permission/,
    );
    f.set("roleId", ownerRole.id);
    await assert.rejects(run(), /staff role/);
    f.set("roleId", staffRole.id);
    f.set("loginEmail", owner.email);
    await assert.rejects(run(), /already has an account/);
    f.set("loginEmail", `staff-${suffix}@example.test`);
    f.set("branchIds", other.id);
    await assert.rejects(run(), /employee’s branch/);
    f.set("branchIds", branch.id);
    await assert.rejects(
      run({ ...ctx, tenant: { ...tenant, plan: { ...plan, maxUsers: 1 } } }),
      /User limit/,
    );
    await run();
    const saved = await root.employee.findUniqueOrThrow({
      where: { id: employee.id },
    });
    const staff = await root.user.findUniqueOrThrow({
      where: { id: saved.userId! },
    });
    assert(verifyPassword("Staff-password-123", staff.password));
    assert.equal(
      await root.invitation.count({ where: { tenantId: tenant.id } }),
      0,
    );
    await root.session.create({
      data: {
        id: suffix,
        userId: staff.id,
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    f.set("active", "false");
    await run();
    assert.equal(await root.session.count({ where: { userId: staff.id } }), 0);
    assert.equal(
      (
        await root.membership.findUniqueOrThrow({
          where: { tenantId_userId: { tenantId: tenant.id, userId: staff.id } },
        })
      ).active,
      false,
    );
    await root.employee.update({
      where: { id: employee.id },
      data: { active: false },
    });
    f.set("active", "true");
    await assert.rejects(run(), /Activate the employee/);
    f.set("id", "another-tenant-record");
    await assert.rejects(run());
  } finally {
    await root.employee.deleteMany({ where: { tenantId: tenant.id } });
    await root.membership.deleteMany({ where: { tenantId: tenant.id } });
    await root.role.deleteMany({ where: { tenantId: tenant.id } });
    await root.branch.deleteMany({ where: { tenantId: tenant.id } });
    await root.tenant.delete({ where: { id: tenant.id } });
    await root.plan.delete({ where: { id: plan.id } });
    await root.user.deleteMany({ where: { email: { contains: suffix } } });
    await root.$disconnect();
    await db.$disconnect();
  }
});
