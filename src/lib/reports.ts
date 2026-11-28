import { can } from "./permissions";
import { hiddenCentralAccountIds } from "./petty-cash";
import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { branchWhere, checkBranch, permitted } from "./operation-access";
import { decimal, type BillLine } from "./billing";
import { today, dubaiDate } from "./finance-ledger";
import { z } from "zod";
export type ReportQuery = {
  from?: string;
  to?: string;
  branch?: string;
  employee?: string;
};
export async function loadReports(tx: Tx, ctx: TenantContext, q: ReportQuery) {
  permitted(ctx, "finance.view");
  const tenantId = ctx.tenant.id;
  const valid = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine(
      (s) =>
        Number.isFinite(Date.parse(s)) &&
        new Date(s).toISOString().slice(0, 10) === s,
    );
  const to = valid.parse(q.to || today()),
    from = valid.parse(q.from || `${to.slice(0, 7)}-01`);
  if (from > to || Date.parse(to) - Date.parse(from) > 366 * 86400000)
    throw Error("Choose a date range of up to one year");
  if (q.branch) await checkBranch(tx, ctx, q.branch);
  const branch = {
    ...branchWhere(ctx),
    ...(q.branch ? { branchId: q.branch } : {}),
  };
  const start = new Date(`${from}T00:00:00+04:00`),
    end = new Date(`${to}T23:59:59.999+04:00`);
  const branches = await tx.branch.findMany({
    where: {
      tenantId,
      active: true,
      ...(!ctx.role.owner ? { id: { in: ctx.member.branchIds } } : {}),
    },
    select: { id: true, name: true },
  });
  const members = await tx.membership.findMany({
    where: { tenantId, active: true },
    include: { user: { select: { id: true, name: true } } },
  });
  const employees = members
    .filter(
      (m) =>
        ctx.role.owner ||
        m.branchIds.some((id) => ctx.member.branchIds.includes(id)),
    )
    .map((m) => m.user);
  if (q.employee && !employees.some((e) => e.id === q.employee))
    throw Error("Employee not accessible");
  const bills = await tx.bill.findMany({
    where: {
      tenantId,
      ...branch,
      kind: { in: ["invoice", "credit"] },
      status: { in: ["issued", "cancelled"] },
      issuedAt: { gte: start, lte: end },
      ...(q.employee ? { createdBy: q.employee } : {}),
    },
  });
  const hiddenAccounts = await hiddenCentralAccountIds(tx, ctx);
  const entries = await tx.moneyEntry.findMany({
    where: {
      tenantId,
      ...branch,
      accountId: { notIn: hiddenAccounts },
      date: { gte: from, lte: to },
      ...(q.employee ? { createdBy: q.employee } : {}),
    },
  });
  const expenses = await tx.expense.findMany({
    where: {
      tenantId,
      ...branch,
      status: "approved",
      billDate: { gte: from, lte: to },
      ...(q.employee ? { createdBy: q.employee } : {}),
    },
  });
  const jobs = await tx.job.findMany({
    where: {
      tenantId,
      ...branch,
      ...(q.employee ? { assigneeId: q.employee } : {}),
    },
  });
  const groups = new Map<
    string,
    {
      section: string;
      label: string;
      amount: ReturnType<typeof decimal>;
      count: number;
    }
  >();
  function add(section: string, label: string, value: string, count = 1) {
    const key = section + ":" + label;
    const row = groups.get(key) ?? {
      section,
      label,
      amount: decimal(0),
      count: 0,
    };
    row.amount = row.amount.plus(value);
    row.count += count;
    groups.set(key, row);
  }
  for (const b of bills) {
    const sign = b.kind === "credit" ? -1 : 1;
    const amt = decimal(b.total).mul(sign).toFixed(2);
    add("Sales by day", dubaiDate(b.issuedAt!), amt);
    const week = new Date(`${dubaiDate(b.issuedAt!)}T00:00:00Z`);
    week.setUTCDate(week.getUTCDate() - ((week.getUTCDay() + 6) % 7));
    add("Sales by week", week.toISOString().slice(0, 10), amt);
    add("Sales by month", dubaiDate(b.issuedAt!).slice(0, 7), amt);
    add(
      "Sales by branch",
      branches.find((x) => x.id === b.branchId)?.name ?? b.branchId,
      amt,
    );
    add(
      "Sales by employee",
      employees.find((x) => x.id === b.createdBy)?.name ?? "Former employee",
      amt,
    );
    add("Financial summary", "Sales including VAT", amt);
    add("Financial summary", "VAT", decimal(b.tax).mul(sign).toFixed(2));
    add(
      "Financial summary",
      "Discounts",
      decimal(b.discount).mul(sign).toFixed(2),
    );
    for (const l of b.lines as BillLine[]) {
      add(
        "Service revenue",
        l.group || l.description,
        decimal(l.net).mul(sign).toFixed(2),
      );
      add(
        "Fees excluding VAT",
        l.category,
        decimal(l.net).mul(sign).toFixed(2),
      );
    }
  }
  for (const e of entries) {
    if (e.sourceType === "receipt" || e.sourceType === "adjustment") {
      add(
        "Financial summary",
        "Customer collections less refunds",
        e.amount.toString(),
      );
      add(
        "Collections by employee",
        employees.find((x) => x.id === e.createdBy)?.name ?? "Former employee",
        e.amount.toString(),
      );
    }
    add("Cash flow", e.sourceType, e.amount.toString());
  }
  for (const e of expenses)
    add(
      "Approved expenses by branch",
      branches.find((b) => b.id === e.branchId)?.name ?? e.branchId,
      e.total.toString(),
    );
  for (const j of jobs) {
    add("Application status", j.status, "0");
    if (j.expiresAt)
      add(
        "Application expiry",
        j.expiresAt < end
          ? "Expired"
          : j.expiresAt.getTime() < end.getTime() + 30 * 86400000
            ? "Within 30 days"
            : "Later",
        "0",
      );
  }
  if (can(ctx.role, "documents.view")) {
    const documents = await tx.customerDocument.findMany({
      where: { tenantId, expiresOn: { not: null } },
      select: { expiresOn: true },
    });
    for (const d of documents)
      add(
        "Document expiry",
        d.expiresOn! <= to
          ? "Expired"
          : Date.parse(d.expiresOn!) < end.getTime() + 30 * 86400000
            ? "Within 30 days"
            : "Later",
        "0",
      );
  }
  const central = await tx.moneyAccount.findMany({
    where: {
      tenantId,
      central: true,
      id: { notIn: hiddenAccounts },
      ...(!ctx.role.owner ? { operatorIds: { has: ctx.userId } } : {}),
    },
  });
  for (const a of central) {
    const sum = await tx.moneyEntry.aggregate({
      where: { tenantId, accountId: a.id, date: { lte: to } },
      _sum: { amount: true },
    });
    add("Petty cash", `Balance at ${to}`, String(sum._sum.amount ?? 0), 0);
  }
  const outstanding = await tx.bill.findMany({
    where: {
      tenantId,
      ...branch,
      kind: "invoice",
      status: { in: ["issued", "cancelled"] },
      issuedAt: { lte: end },
      ...(q.employee ? { createdBy: q.employee } : {}),
    },
    select: { id: true, total: true },
  });
  const ids = outstanding.map((b) => b.id);
  const allocations = await tx.allocation.groupBy({
    by: ["invoiceId"],
    where: { tenantId, invoiceId: { in: ids }, createdAt: { lte: end } },
    _sum: { amount: true },
  });
  const credits = await tx.bill.groupBy({
    by: ["parentId"],
    where: {
      tenantId,
      parentId: { in: ids },
      kind: "credit",
      issuedAt: { lte: end },
    },
    _sum: { total: true },
  });
  const balance = outstanding.reduce(
    (sum, b) =>
      sum
        .plus(b.total)
        .minus(allocations.find((a) => a.invoiceId === b.id)?._sum.amount ?? 0)
        .minus(credits.find((c) => c.parentId === b.id)?._sum.total ?? 0),
    decimal(0),
  );
  add("Financial summary", `Outstanding at ${to}`, balance.toFixed(2), 0);
  return {
    ctx,
    from,
    to,
    branches,
    employees,
    rows: [...groups.values()].map((r) => ({
      ...r,
      amount: r.amount.toFixed(2),
    })),
  };
}
export function reportsCsv(
  rows: { section: string; label: string; amount: string; count: number }[],
) {
  const cell = (s: string) =>
    `"${(/^[=+\-@\t\r]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"`;
  return [
    "Section,Description,Amount AED,Count",
    ...rows.map((r) =>
      [r.section, r.label, r.amount, String(r.count)].map(cell).join(","),
    ),
  ].join("\r\n");
}
