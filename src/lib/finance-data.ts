import { hiddenCentralAccountIds } from "./petty-cash";
import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { branchWhere, checkBranch, permitted } from "./operation-access";
import { can } from "./permissions";
import { accountBalance, expenseDue, today } from "./finance-ledger";
export type FinanceQuery = {
  id?: string;
  branch?: string;
  q?: string;
  status?: string;
  page?: string;
  date?: string;
};
export async function loadFinance(
  tx: Tx,
  ctx: TenantContext,
  section: string,
  q: FinanceQuery,
) {
  const tenantId = ctx.tenant.id,
    scope = {
      tenantId,
      ...branchWhere(ctx),
      ...(q.branch ? { branchId: q.branch } : {}),
    };
  if (q.branch) await checkBranch(tx, ctx, q.branch);
  const branches = await tx.branch.findMany({
    where: {
      tenantId,
      active: true,
      ...(!ctx.role.owner ? { id: { in: ctx.member.branchIds } } : {}),
    },
    orderBy: { name: "asc" },
  });
  const page = Math.max(1, Math.min(100000, Number(q.page) || 1)),
    paging = { skip: (page - 1) * 50, take: 51 };
  const finance =
    can(ctx.role, "finance.view") || can(ctx.role, "finance.manage");
  const review =
    finance ||
    can(ctx.role, "expenses.approve") ||
    can(ctx.role, "refunds.approve") ||
    can(ctx.role, "closing.approve");
  const hiddenAccounts = await hiddenCentralAccountIds(tx, ctx);
  const accounts = await tx.moneyAccount.findMany({
    where: {
      ...scope,
      id: { notIn: hiddenAccounts },
      active: true,
      ...(!finance ? { kind: "cash" } : {}),
    },
    orderBy: { name: "asc" },
  });
  const selected = q.id && q.id !== "new" ? q.id : undefined;
  const suppliers = ["suppliers", "expenses"].includes(section)
    ? await tx.supplier.findMany({
        where: {
          tenantId,
          ...(q.q && section === "suppliers"
            ? { name: { contains: q.q, mode: "insensitive" as const } }
            : {}),
        },
        orderBy: { name: "asc" },
        ...(section === "suppliers" ? paging : {}),
      })
    : [];
  const categories =
    section === "expenses"
      ? await tx.expenseCategory.findMany({
          where: { tenantId },
          orderBy: { name: "asc" },
        })
      : [];
  const expense =
    section === "expenses" && selected
      ? await tx.expense.findFirstOrThrow({ where: { ...scope, id: selected } })
      : null;
  const supplier =
    section === "suppliers" && selected
      ? await tx.supplier.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: selected } },
        })
      : null;
  const expenses = ["expenses", "suppliers"].includes(section)
    ? await tx.expense.findMany({
        where: {
          ...scope,
          ...(supplier ? { supplierId: supplier.id } : {}),
          ...(q.q && section === "expenses"
            ? {
                OR: [
                  { number: { contains: q.q, mode: "insensitive" as const } },
                  {
                    description: {
                      contains: q.q,
                      mode: "insensitive" as const,
                    },
                  },
                ],
              }
            : {}),
          ...(q.status ? { status: q.status } : {}),
        },
        orderBy: { createdAt: "desc" },
        ...(supplier ? {} : paging),
      })
    : [];
  const expenseIds = expense
    ? [expense.id]
    : supplier
      ? expenses.map((e) => e.id)
      : [];
  const payments = expenseIds.length
    ? await tx.expensePayment.findMany({
        where: { ...scope, expenseId: { in: expenseIds } },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const credits = expenseIds.length
    ? await tx.expenseCredit.findMany({
        where: { ...scope, expenseId: { in: expenseIds } },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const files =
    expense && can(ctx.role, "documents.view")
      ? await tx.expenseFile.findMany({
          where: { tenantId, expenseId: expense.id },
        })
      : [];
  const approvals =
    section === "approvals"
      ? await tx.approval.findMany({
          where: {
            ...scope,
            ...(!review ? { requestedBy: ctx.userId } : {}),
            ...(selected ? { id: selected } : {}),
            ...(q.status ? { status: q.status } : {}),
          },
          orderBy: { createdAt: "desc" },
          ...paging,
        })
      : [];
  const shifts =
    section === "closing"
      ? await tx.cashShift.findMany({
          where: { ...scope, ...(!review ? { cashierId: ctx.userId } : {}) },
          orderBy: { createdAt: "desc" },
          ...paging,
        })
      : [];
  const closings =
    section === "closing" && review
      ? await tx.dailyClosing.findMany({
          where: scope,
          orderBy: { date: "desc" },
          ...paging,
        })
      : [];
  const entries =
    section === "accounts"
      ? await tx.moneyEntry.findMany({
          where: {
            ...scope,
            accountId: {
              notIn: hiddenAccounts,
              ...(selected ? { equals: selected } : {}),
            },
            ...(q.date ? { date: q.date } : {}),
          },
          orderBy: { createdAt: "desc" },
          ...paging,
        })
      : [];
  if (
    selected &&
    section === "accounts" &&
    !accounts.some((a) => a.id === selected)
  )
    throw new Error("Account not accessible");
  const balances =
    section === "accounts"
      ? await Promise.all(
          accounts.map(async (a) => ({
            ...a,
            balance: (await accountBalance(tx, tenantId, a.id)).toFixed(2),
          })),
        )
      : [];
  const transfers =
    section === "accounts"
      ? await tx.moneyTransfer.findMany({
          where: {
            tenantId,
            fromId: { in: accounts.map((a) => a.id) },
            toId: { in: accounts.map((a) => a.id) },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        })
      : [];
  const jobs =
    section === "expenses" && can(ctx.role, "costs.view")
      ? await tx.job.findMany({
          where: scope,
          select: { id: true, title: true, branchId: true },
          orderBy: { createdAt: "desc" },
          take: 500,
        })
      : [];
  const outstanding = await Promise.all(
    expenses.map(async (e) => ({
      ...e,
      due: (await expenseDue(tx, tenantId, e.id)).toFixed(2),
    })),
  );
  return {
    ctx,
    branches,
    accounts,
    balances,
    suppliers,
    supplier,
    categories,
    expense,
    expenses: outstanding,
    payments,
    credits,
    files,
    approvals,
    shifts,
    closings,
    entries,
    transfers,
    jobs,
    page,
    expenseBalance: expense
      ? (await expenseDue(tx, tenantId, expense.id)).toFixed(2)
      : "0",
    today: today(),
  };
}
