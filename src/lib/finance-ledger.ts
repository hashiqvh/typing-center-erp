import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { checkBranch } from "./operation-access";
import { decimal } from "./billing";
import { can } from "./permissions";
export const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export const dubaiDate = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
export function businessDate(value: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value ||
    value > today()
  )
    throw new Error("Enter a valid business date, no later than today");
  return value;
}
export async function openPeriod(
  tx: Tx,
  ctx: TenantContext,
  branchId: string,
  date: string,
) {
  await checkBranch(tx, ctx, branchId);
  businessDate(date);
  if (
    await tx.dailyClosing.count({
      where: {
        tenantId: ctx.tenant.id,
        branchId,
        date: { gte: date },
        status: { in: ["submitted", "approved"] },
      },
    })
  )
    throw new Error(
      "This period is locked. An authorized owner must reopen the closing first.",
    );
}
export async function account(tx: Tx, ctx: TenantContext, id: string) {
  const a = await tx.moneyAccount.findUniqueOrThrow({
    where: { tenantId_id: { tenantId: ctx.tenant.id, id }, active: true },
  });
  if (
    a.central &&
    !ctx.role.owner &&
    (!can(ctx.role, "pettycash.manage") || !a.operatorIds.includes(ctx.userId))
  )
    throw new Error("Central petty cash access denied");
  if (!a.central) await checkBranch(tx, ctx, a.branchId);
  return a;
}
export async function accountBalance(
  tx: Tx,
  tenantId: string,
  accountId: string,
  date = today(),
) {
  const sum = await tx.moneyEntry.aggregate({
    where: { tenantId, accountId, date: { lte: date } },
    _sum: { amount: true },
  });
  return decimal(sum._sum.amount ?? 0);
}
export async function paymentAccount(
  tx: Tx,
  ctx: TenantContext,
  branchId: string,
  kind: string,
  selected?: string,
) {
  await checkBranch(tx, ctx, branchId);
  if (selected) {
    const a = await account(tx, ctx, selected);
    if (a.central || a.branchId !== branchId || a.kind !== kind)
      throw new Error("Account must match the branch and payment method");
    return a;
  }
  const a = await tx.moneyAccount.upsert({
    where: {
      tenantId_branchId_name: {
        tenantId: ctx.tenant.id,
        branchId,
        name: `Default ${kind}`,
      },
    },
    create: {
      tenantId: ctx.tenant.id,
      branchId,
      name: `Default ${kind}`,
      kind,
    },
    update: {},
  });
  if (!a.active) throw new Error("Choose an active account");
  return a;
}
export async function postMoney(
  tx: Tx,
  ctx: TenantContext,
  input: {
    accountId: string;
    amount: string;
    date: string;
    sourceType: string;
    sourceId: string;
    reason: string;
    shiftId?: string;
  },
) {
  const a = await account(tx, ctx, input.accountId);
  await openPeriod(
    tx,
    a.central
      ? {
          ...ctx,
          member: {
            ...ctx.member,
            branchIds: [...ctx.member.branchIds, a.branchId],
          },
        }
      : ctx,
    a.branchId,
    input.date,
  );
  let shiftId = input.shiftId;
  if (a.kind === "cash") {
    if (
      decimal(input.amount).lt(0) &&
      decimal(input.amount)
        .negated()
        .gt(await accountBalance(tx, ctx.tenant.id, a.id, input.date))
    )
      throw new Error("Insufficient cash in this drawer");
    const shift = await tx.cashShift.findFirst({
      where: {
        tenantId: ctx.tenant.id,
        accountId: a.id,
        status: { in: ["open", "submitted", "rejected"] },
      },
    });
    if (shift) {
      if (shift.status !== "open" || shift.date !== input.date)
        throw new Error(
          "Cash drawer is awaiting approval or belongs to another business date",
        );
      if (
        shift.cashierId !== ctx.userId &&
        !can(ctx.role, "finance.manage") &&
        !(input.sourceType === "adjustment" && can(ctx.role, "refunds.approve"))
      )
        throw new Error("This drawer belongs to another cashier");
      shiftId = shift.id;
    } else if (
      can(ctx.role, "closing.manage") &&
      !can(ctx.role, "finance.manage")
    )
      throw new Error("Open your cash shift before recording cash");
  }
  return tx.moneyEntry.create({
    data: {
      ...input,
      shiftId,
      tenantId: ctx.tenant.id,
      branchId: a.branchId,
      createdBy: ctx.userId,
    },
  });
}
export async function expenseDue(tx: Tx, tenantId: string, expenseId: string) {
  const e = await tx.expense.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: expenseId } },
  });
  const [p, c] = await Promise.all([
    tx.expensePayment.aggregate({
      where: { tenantId, expenseId },
      _sum: { amount: true },
    }),
    tx.expenseCredit.aggregate({
      where: { tenantId, expenseId },
      _sum: { total: true },
    }),
  ]);
  return decimal(e.total)
    .minus(p._sum.amount ?? 0)
    .minus(c._sum.total ?? 0);
}
