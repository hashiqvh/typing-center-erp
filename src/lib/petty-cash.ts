import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { can } from "./permissions";
import { runFinance } from "./finance-operations";
import { z } from "zod";
export async function centralAccount(tx: Tx, ctx: TenantContext) {
  const a = await tx.moneyAccount.findFirstOrThrow({
    where: { tenantId: ctx.tenant.id, central: true, active: true },
  });
  if (
    !ctx.role.owner &&
    (!can(ctx.role, "pettycash.manage") || !a.operatorIds.includes(ctx.userId))
  )
    throw Error("You are not a designated central petty cash operator");
  return a;
}
export async function runPetty(
  tx: Tx,
  ctx: TenantContext,
  op: string,
  f: FormData,
  file?: { bytes: Buffer; name: string },
) {
  const tenantId = ctx.tenant.id;
  if (op === "petty.configure") {
    if (!ctx.role.owner)
      throw Error("Only the business owner can configure central cash");
    const branchId = z.string().min(1).parse(f.get("branchId"));
    await tx.branch.findFirstOrThrow({
      where: { tenantId, id: branchId, active: true },
    });
    const operatorIds = [...new Set(f.getAll("operatorIds").map(String))];
    if (
      (await tx.membership.count({
        where: { tenantId, userId: { in: operatorIds }, active: true },
      })) !== operatorIds.length
    )
      throw Error("Select active staff");
    const existing = await tx.moneyAccount.findFirst({
      where: { tenantId, central: true },
    });
    if (existing) {
      if (existing.branchId !== branchId)
        throw Error(
          "The central account's home branch cannot change after setup",
        );
      await tx.moneyAccount.update({
        where: { id: existing.id },
        data: { operatorIds },
      });
    } else
      await tx.moneyAccount.create({
        data: {
          tenantId,
          branchId,
          name: "Central petty cash",
          kind: "cash",
          central: true,
          operatorIds,
        },
      });
    return { success: "Central petty cash operators saved." };
  }
  const a = await centralAccount(tx, ctx);
  const input = new FormData();
  for (const [k, v] of f.entries()) input.append(k, v);
  const grantBranches = new Set([a.branchId]);
  let operation = "";
  if (op === "petty.expense") {
    const branchId = z.string().min(1).parse(f.get("branchId"));
    await tx.branch.findFirstOrThrow({
      where: { tenantId, id: branchId, active: true },
    });
    grantBranches.add(branchId);
    operation = "expense.save";
    input.delete("id");
    input.delete("jobId");
  } else if (["petty.submit", "petty.pay", "petty.upload"].includes(op)) {
    const expense = await tx.expense.findFirstOrThrow({
      where: { tenantId, id: String(f.get("id")), centralAccountId: a.id },
    });
    grantBranches.add(expense.branchId);
    operation =
      op === "petty.submit"
        ? "expense.submit"
        : op === "petty.pay"
          ? "expense.pay"
          : "expense.upload";
    input.set("accountId", a.id);
  } else if (op === "petty.open") {
    operation = "shift.open";
    input.set("accountId", a.id);
  } else if (op === "petty.close") {
    const shift = await tx.cashShift.findFirstOrThrow({
      where: {
        tenantId,
        id: String(f.get("id")),
        accountId: a.id,
        cashierId: ctx.userId,
      },
    });
    input.set("id", shift.id);
    operation = "shift.submit";
  } else throw Error("Unknown central cash action");
  // Explicit central-account grant is restricted to this operation and selected central record.
  // It never grants general branch/customer/financial visibility or modifies the persisted role.
  const limited = {
    ...ctx,
    member: {
      ...ctx.member,
      branchIds: [...new Set([...ctx.member.branchIds, ...grantBranches])],
    },
  };
  const result = await runFinance(
    tx,
    limited,
    operation,
    input,
    file,
    async () => {
      throw Error("Approval must be performed from Approvals");
    },
  );
  if (op === "petty.expense") {
    const id = new URL(
      ("link" in result ? result.link : undefined)!,
      "http://local",
    ).searchParams.get("id")!;
    await tx.expense.update({
      where: { id },
      data: { centralAccountId: a.id },
    });
  }
  return { ...result, link: `/t/${tenantId}/petty-cash` };
}
export async function hiddenCentralAccountIds(tx: Tx, ctx: TenantContext) {
  if (ctx.role.owner) return [];
  const accounts = await tx.moneyAccount.findMany({
    where: { tenantId: ctx.tenant.id, central: true },
    select: { id: true, operatorIds: true },
  });
  return accounts
    .filter(
      (a) =>
        !can(ctx.role, "pettycash.manage") ||
        !a.operatorIds.includes(ctx.userId),
    )
    .map((a) => a.id);
}
