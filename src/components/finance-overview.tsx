import { hiddenCentralAccountIds } from "@/lib/petty-cash";
import {
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
  ReceiptText,
  ShieldCheck,
  ChartNoAxesCombined,
} from "lucide-react";
import Link from "next/link";
import { tenantAccess } from "@/lib/auth";
import { branchWhere, checkBranch } from "@/lib/operation-access";
import { can } from "@/lib/permissions";
import { today } from "@/lib/finance-ledger";
import { decimal } from "@/lib/billing";
import { Panel, Stats, money, Badge } from "./ui";
export async function FinanceOverview({
  tenantId,
  branchId,
}: {
  tenantId: string;
  branchId?: string;
}) {
  const d = await tenantAccess(
    tenantId,
    "dashboard.view",
    false,
    async (tx, ctx) => {
      if (branchId) await checkBranch(tx, ctx, branchId);
      const scope = {
          tenantId,
          ...branchWhere(ctx),
          ...(branchId ? { branchId } : {}),
        },
        finance = can(ctx.role, "finance.view");
      if (!finance)
        return {
          invoicesToday:
            can(ctx.role, "invoices.draft") || can(ctx.role, "invoices.view")
              ? await tx.bill.count({
                  where: {
                    ...scope,
                    createdBy: ctx.userId,
                    kind: "invoice",
                    createdAt: { gte: new Date(`${today()}T00:00:00+04:00`) },
                  },
                })
              : 0,
          quotesToday: can(ctx.role, "quotes.view")
            ? await tx.bill.count({
                where: {
                  ...scope,
                  createdBy: ctx.userId,
                  kind: "quote",
                  createdAt: { gte: new Date(`${today()}T00:00:00+04:00`) },
                },
              })
            : 0,
          collectionsToday: can(ctx.role, "payments.view")
            ? (
                await tx.moneyEntry.aggregate({
                  where: {
                    ...scope,
                    createdBy: ctx.userId,
                    sourceType: "receipt",
                    date: today(),
                  },
                  _sum: { amount: true },
                })
              )._sum.amount
            : null,
          pending: can(ctx.role, "jobs.view")
            ? await tx.job.count({
                where: {
                  ...scope,
                  assigneeId: ctx.userId,
                  status: {
                    notIn: [
                      "completed",
                      "cancelled",
                      "Completed",
                      "Delivered",
                      "Rejected",
                    ],
                  },
                },
              })
            : 0,
          finance: false as const,
          ctx,
          jobs: can(ctx.role, "jobs.view")
            ? await tx.job.findMany({
                where: {
                  ...scope,
                  ...(!can(ctx.role, "jobs.assign")
                    ? { assigneeId: ctx.userId }
                    : {}),
                  status: { notIn: ["completed", "cancelled"] },
                },
                orderBy: { createdAt: "desc" },
                take: 8,
              })
            : [],
        };
      const hiddenAccounts = await hiddenCentralAccountIds(tx, ctx);
      const entryScope = { ...scope, accountId: { notIn: hiddenAccounts } };
      const start = today().slice(0, 4) + "-01-01";
      const [accounts, balances, monthly, expenses, credits, latest, pending] =
        await Promise.all([
          tx.moneyAccount.findMany({
            where: { ...scope, id: { notIn: hiddenAccounts } },
            orderBy: { name: "asc" },
          }),
          tx.moneyEntry.groupBy({
            by: ["accountId"],
            where: entryScope,
            _sum: { amount: true },
          }),
          tx.moneyEntry.groupBy({
            by: ["date"],
            where: {
              ...entryScope,
              date: { gte: start },
              sourceType: {
                in: ["receipt", "income", "adjustment", "incomeReversal"],
              },
            },
            _sum: { amount: true },
          }),
          tx.expense.aggregate({
            where: { ...scope, status: "approved" },
            _sum: { total: true },
          }),
          tx.expenseCredit.aggregate({ where: scope, _sum: { total: true } }),
          tx.moneyEntry.findMany({
            where: entryScope,
            orderBy: { createdAt: "desc" },
            take: 8,
          }),
          tx.approval.count({ where: { ...scope, status: "submitted" } }),
        ]);
      return {
        finance: true as const,
        ctx,
        accounts,
        balances,
        monthly,
        expenses,
        credits,
        latest,
        pending,
      };
    },
  );
  if (!d.finance)
    return (
      <>
        <Stats
          items={[
            {
              note: "Created by you",
              label: "Today’s invoices",
              value: String(d.invoicesToday),
            },
            {
              note: "Created by you",
              label: "Today’s quotations",
              value: String(d.quotesToday),
            },
            {
              note: "Recorded payments",
              label: "Your collections today",
              value: money(Number(d.collectionsToday ?? 0)),
            },
            {
              note: "Assigned to you",
              label: "Pending applications",
              value: String(d.pending),
            },
          ]}
        />
        <div className="two-col">
          <Panel title="Your work">
            <p>
              Open your assigned jobs, customer records and billing tools from
              the menu.
            </p>
            {d.jobs.map((j) => (
              <p key={j.id}>
                <Link href={`/t/${tenantId}/jobs?id=${j.id}`}>{j.title}</Link>{" "}
                <Badge>{j.status.replaceAll("_", " ")}</Badge>
              </p>
            ))}
          </Panel>
          <Panel title="Your activities">
            <p>{d.ctx.tenant.name}</p>
            <p>{d.ctx.role.name} · AED · Dubai time</p>
          </Panel>
        </div>
      </>
    );
  const months = Array.from({ length: 12 }, (_, i) => ({
    name: new Date(2026, i, 1).toLocaleDateString("en", { month: "short" }),
    value: d.monthly
      .filter((r) => Number(r.date.slice(5, 7)) === i + 1)
      .reduce((s, r) => s.plus(r._sum.amount ?? 0), decimal(0)),
  }));
  const max = Math.max(4, ...months.map((m) => Math.abs(Number(m.value))));
  const balance = d.balances.reduce(
    (s, b) => s.plus(b._sum.amount ?? 0),
    decimal(0),
  );
  const netExpenses = decimal(d.expenses._sum.total ?? 0).minus(
    d.credits._sum.total ?? 0,
  );
  const yearIncome = months.reduce((sum, m) => sum.plus(m.value), decimal(0));
  return (
    <div className="money-dashboard">
      <section className="balance-card">
        <div className="card-caption">
          <span className="metric-icon">
            <Wallet size={19} />
          </span>
          <h2>Account balance</h2>
          <span className="currency-chip">AED</span>
        </div>
        <div className="hero-amount">{money(Number(balance))}</div>
        <p className="metric-note">Across your cash, bank and card accounts</p>
        <div className="balance-actions">
          {can(d.ctx.role, "finance.manage") && (
            <Link className="primary" href={`/t/${tenantId}/accounts`}>
              <ArrowUpRight size={16} /> Add income
            </Link>
          )}
          {can(d.ctx.role, "payments.collect") && (
            <Link className="secondary" href={`/t/${tenantId}/payments?id=new`}>
              <ArrowDownLeft size={16} /> Collect payment
            </Link>
          )}
        </div>
        <div className="wallet-heading">
          <h3>My accounts</h3>
          {can(d.ctx.role, "finance.manage") && (
            <Link href={`/t/${tenantId}/accounts`}>+ Add new</Link>
          )}
        </div>
        <div className="account-tiles">
          {d.accounts.map((a) => (
            <Link key={a.id} href={`/t/${tenantId}/accounts?id=${a.id}`}>
              <span className="wallet-name">
                <Wallet size={16} />
                {a.name}
              </span>
              <strong>
                {money(
                  Number(
                    d.balances.find((b) => b.accountId === a.id)?._sum.amount ??
                      0,
                  ),
                )}
              </strong>
              <small>{a.kind === "card" ? "Card clearing" : a.kind}</small>
            </Link>
          ))}
        </div>
        {!d.accounts.length && (
          <div className="quiet-empty">
            <Wallet size={25} />
            <strong>Your accounts start here</strong>
            <p>Add your cash drawer or bank account to track balances.</p>
            <Link href={`/t/${tenantId}/accounts`}>Set up accounts →</Link>
          </div>
        )}
      </section>
      <section className="compact-metric expense-metric">
        <div className="card-caption">
          <span className="metric-icon">
            <ReceiptText size={19} />
          </span>
          <h2>Total expenses</h2>
        </div>
        <strong>{money(Number(netExpenses))}</strong>
        <p className="metric-note">Approved expenses, less credits</p>
      </section>
      <section className="compact-metric approval-metric">
        <div className="card-caption">
          <span className="metric-icon">
            <ShieldCheck size={19} />
          </span>
          <h2>Pending approvals</h2>
        </div>
        <strong>{d.pending}</strong>
        <p className="metric-note">Awaiting review across your branches</p>
      </section>
      <section className="overview-chart">
        <div className="card-caption">
          <span className="metric-icon">
            <ChartNoAxesCombined size={19} />
          </span>
          <h2>Income overview</h2>
          <span className="chart-year">{today().slice(0, 4)}</span>
        </div>
        <div className="chart-total">
          {money(Number(yearIncome))}
          <span>Collections & other income · net of refunds</span>
        </div>
        <div className="chart-with-scale">
          <div className="chart-scale">
            {[1, 0.75, 0.5, 0.25, 0].map((n) => (
              <span key={n}>{Math.round(max * n).toLocaleString()}</span>
            ))}
          </div>
          <div
            className="income-chart"
            role="img"
            aria-label={months
              .map((m) => `${m.name}: ${m.value.toFixed(2)} AED`)
              .join(", ")}
          >
            {months.map((m) => (
              <div
                className="chart-column"
                key={m.name}
                title={`${m.name}: ${money(Number(m.value))}`}
              >
                <div className="chart-track">
                  <div
                    className={`chart-bar ${m.value.lt(0) ? "negative" : ""}`}
                    style={{
                      height: `${Math.max(m.value.isZero() ? 0 : 2, (Math.abs(Number(m.value)) / max) * 100)}%`,
                    }}
                  />
                </div>
                <span>{m.name}</span>
              </div>
            ))}
          </div>
        </div>
        {months.every((m) => m.value.isZero()) && (
          <p className="chart-empty">Your first collection will appear here.</p>
        )}
      </section>
      <section className="quick-work">
        <div className="card-caption">
          <h2>Daily activities</h2>
        </div>
        <Link href={`/t/${tenantId}/expenses`}>
          <span className="shortcut-icon">
            <ReceiptText size={19} />
          </span>
          <span>
            <strong>Expenses & supplier bills</strong>
            <small>Keep spending up to date</small>
          </span>
          <ArrowUpRight size={16} />
        </Link>
        <Link href={`/t/${tenantId}/closing`}>
          <span className="shortcut-icon">
            <ShieldCheck size={19} />
          </span>
          <span>
            <strong>Daily closing</strong>
            <small>Review the day’s cash and accounts</small>
          </span>
          <ArrowUpRight size={16} />
        </Link>
      </section>
      <section className="recent-card">
        <div className="card-caption">
          <h2>Recent transactions</h2>
          <Link href={`/t/${tenantId}/accounts`}>View all ↗</Link>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Activity</th>
                <th>Date</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {d.latest.slice(0, 5).map((e) => (
                <tr key={e.id}>
                  <td>{e.reason}</td>
                  <td>{e.date}</td>
                  <td className={e.amount.gte(0) ? "positive-amount" : ""}>
                    {money(Number(e.amount))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!d.latest.length && (
          <div className="quiet-empty">
            <ReceiptText size={24} />
            <strong>No transactions yet</strong>
            <p>Recorded income and payments will appear here.</p>
          </div>
        )}
      </section>
    </div>
  );
}
