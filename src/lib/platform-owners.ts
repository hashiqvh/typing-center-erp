import { z } from "zod";
import type { Tx } from "./db";
import { hashPassword } from "./crypto";

export const ownerPassword = z
  .string()
  .min(12, "Password must contain at least 12 characters.")
  .max(128);

export async function createOwnerLogin(
  tx: Tx,
  tenantId: string,
  form: FormData,
) {
  const email = z.email().parse(form.get("email")).toLowerCase();
  const name = z.string().trim().min(1).max(100).parse(form.get("ownerName"));
  const password = ownerPassword.parse(form.get("password"));
  if (await tx.user.findUnique({ where: { email } }))
    throw new Error(
      "This email already has an account. Use a different owner email; existing account passwords are never overwritten during setup.",
    );
  const role = await tx.role.findFirstOrThrow({
    where: { tenantId, owner: true },
  });
  if (await tx.membership.count({ where: { tenantId, roleId: role.id } }))
    throw new Error(
      "This tenant already has an owner login. Manage that login below.",
    );
  const tenant = await tx.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    include: { plan: true },
  });
  if (
    (await tx.membership.count({ where: { tenantId, active: true } })) >=
    tenant.plan.maxUsers
  )
    throw new Error("The tenant has reached its user limit.");
  const branches = await tx.branch.findMany({
    where: { tenantId, active: true },
  });
  if (!branches.length)
    throw new Error(
      "Create an active branch before setting up the owner login.",
    );
  const user = await tx.user.create({
    data: { email, name, password: hashPassword(password) },
  });
  await tx.membership.create({
    data: {
      tenantId,
      userId: user.id,
      roleId: role.id,
      branchIds: branches.map((b) => b.id),
    },
  });
  await tx.invitation.updateMany({
    where: { tenantId, roleId: role.id, acceptedAt: null },
    data: { expiresAt: new Date(0) },
  });
  return user;
}

export async function manageOwnerLogin(
  tx: Tx,
  tenantId: string,
  membershipId: string,
  operation: "password" | "disable" | "enable",
  password?: unknown,
) {
  const member = await tx.membership.findFirstOrThrow({
    where: {
      id: membershipId,
      tenantId,
      role: { owner: true },
      user: { platform: false },
    },
    include: { user: true },
  });
  if (operation === "password") {
    await tx.user.update({
      where: { id: member.userId },
      data: { password: hashPassword(ownerPassword.parse(password)) },
    });
    await tx.authToken.deleteMany({ where: { userId: member.userId } });
  } else {
    if (operation === "enable" && !member.active) {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        include: { plan: true },
      });
      if (
        (await tx.membership.count({ where: { tenantId, active: true } })) >=
        tenant.plan.maxUsers
      )
        throw new Error("The tenant has reached its user limit.");
    }
    await tx.membership.update({
      where: { id: member.id },
      data: { active: operation === "enable" },
    });
    if (operation === "disable")
      await tx.invitation.updateMany({
        where: { tenantId, roleId: member.roleId, acceptedAt: null },
        data: { expiresAt: new Date(0) },
      });
  }
  await tx.session.deleteMany({ where: { userId: member.userId } });
}
