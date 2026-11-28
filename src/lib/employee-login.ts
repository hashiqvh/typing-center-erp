import { z } from "zod";
import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { checkBranch, permitted } from "./operation-access";
import { hashPassword } from "./crypto";

export async function saveEmployeeLogin(
  tx: Tx,
  ctx: TenantContext,
  f: FormData,
) {
  permitted(ctx, "employees.manage");
  permitted(ctx, "users.manage");
  const tenantId = ctx.tenant.id;
  const id = z.string().min(1).parse(f.get("id"));
  const employee = await tx.employee.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id } },
  });
  await checkBranch(tx, ctx, employee.branchId);
  const userId = employee.userId || String(f.get("existingUserId") || "");
  const member = userId
    ? await tx.membership.findUniqueOrThrow({
        where: { tenantId_userId: { tenantId, userId } },
        include: { role: true, user: true },
      })
    : null;
  if (member) {
    if (
      member.role.owner ||
      member.user.platform ||
      member.userId === ctx.userId
    )
      throw new Error("Owner and your own login cannot be changed here.");
    for (const branch of member.branchIds) await checkBranch(tx, ctx, branch);
    if (
      await tx.employee.count({ where: { tenantId, userId, id: { not: id } } })
    )
      throw new Error("This login is already linked to another employee.");
  }
  const active = f.get("active") === "true";
  if (active && !employee.active)
    throw new Error("Activate the employee before enabling login.");
  const roleId = z.string().min(1).parse(f.get("roleId"));
  const role = await tx.role.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: roleId } },
  });
  if (role.owner) throw new Error("Choose a staff role, not Owner.");
  const branchIds = [...new Set(f.getAll("branchIds").map(String))];
  if (!branchIds.includes(employee.branchId))
    throw new Error("Include the employee’s branch in login access.");
  for (const branch of branchIds) await checkBranch(tx, ctx, branch);
  if (active && !member?.active) {
    const used = await tx.membership.count({
      where: { tenantId, active: true },
    });
    const pending = await tx.invitation.count({
      where: { tenantId, acceptedAt: null, expiresAt: { gt: new Date() } },
    });
    if (used + pending >= ctx.tenant.plan.maxUsers)
      throw new Error("User limit reached, including pending invitations.");
  }
  let linkedUserId = userId;
  if (!member) {
    const email = z.email().parse(f.get("loginEmail")).toLowerCase();
    const password = z.string().min(12).max(128).parse(f.get("password"));
    if (await tx.user.findUnique({ where: { email } }))
      throw new Error(
        "This email already has an account. Link an existing staff login or use a different email.",
      );
    const user = await tx.user.create({
      data: { email, name: employee.name, password: hashPassword(password) },
    });
    linkedUserId = user.id;
    await tx.membership.create({
      data: { tenantId, userId: user.id, roleId, branchIds, active },
    });
  } else {
    await tx.membership.update({
      where: { id: member.id },
      data: { roleId, branchIds, active },
    });
    await tx.session.deleteMany({ where: { userId } });
    await tx.invitation.updateMany({
      where: { tenantId, email: member.user.email, acceptedAt: null },
      data: { expiresAt: new Date(0) },
    });
  }
  await tx.employee.update({ where: { id }, data: { userId: linkedUserId } });
  return {
    success: member
      ? "Staff access saved. Previous sessions signed out."
      : "Staff login created. Share the email and password with the employee.",
    link: `/t/${tenantId}/employees?id=${id}`,
  };
}
