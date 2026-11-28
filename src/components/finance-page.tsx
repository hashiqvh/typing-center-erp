import {
  ClosingSummary,
  ApprovalDetails,
  approvalLabels,
} from "./closing-summary";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireUser, tenantAccess } from "@/lib/auth";
import { can, writable } from "@/lib/permissions";
import { workspaceLinks, sectionPermission } from "@/lib/navigation";
import { loadFinance, type FinanceQuery } from "@/lib/finance-data";
import { approvalPermission } from "@/lib/finance-operations";
import { decimal } from "@/lib/billing";
import { operate } from "@/app/operations-actions";
import { Form } from "./form";
import {
  Shell,
  Heading,
  Panel,
  Field,
  Hidden,
  Badge,
  money,
  Stats,
} from "./ui";
import type { ReactNode } from "react";
const titles: Record<string, string> = {
  suppliers: "Suppliers",
  expenses: "Expenses & supplier bills",
  accounts: "Accounts & income",
  approvals: "Approvals",
  closing: "Shifts & daily closing",
};
function Select({
  label,
  name,
  options,
  value,
  optional = false,
}: {
  label: string;
  name: string;
  options: { id: string; name: string }[];
  value?: string;
  optional?: boolean;
}) {
  return (
    <label className="field">
      {label}
      <select
        aria-label={label}
        name={name}
        defaultValue={value ?? ""}
        required={!optional}
      >
        <option value="">{optional ? "None" : "Choose…"}</option>
        {options.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
}
export async function FinancePage({
  tenantId,
  section,
  query,
}: {
  tenantId: string;
  section: string;
  query: FinanceQuery;
}) {
  const user = await requireUser();
  const role = await tenantAccess(
    tenantId,
    "dashboard.view",
    false,
    async (_, ctx) => ctx.role,
  );
  const d = await tenantAccess(
    tenantId,
    sectionPermission(role, section),
    false,
    (tx, ctx) => loadFinance(tx, ctx, section, query),
  );
  const { ctx } = d,
    base = `/t/${tenantId}/${section}`,
    manage = can(role, "finance.manage"),
    edit = writable(ctx.tenant);
  const fields = (op: string, id?: string) => (
    <>
      <Hidden name="tenantId" value={tenantId} />
      <Hidden name="op" value={op} />
      <Hidden name="requestKey" value={randomUUID()} />
      {id && <Hidden name="id" value={id} />}
    </>
  );
  const form = (
    op: string,
    label: string,
    children: ReactNode,
    id?: string,
  ) => (
    <Form action={operate} disabled={!edit} label={label}>
      {fields(op, id)}
      {children}
    </Form>
  );
  const branch = (value?: string) => (
    <Select
      label="Branch"
      name="branchId"
      options={d.branches}
      value={value ?? query.branch ?? d.branches[0]?.id}
    />
  );
  const accounts = (name = "accountId", label = "Account", value?: string) => (
    <Select
      label={label}
      name={name}
      options={d.accounts.map((a) => ({
        id: a.id,
        name: `${d.branches.find((b) => b.id === a.branchId)?.name} · ${a.name} (${a.kind})`,
      }))}
      value={value}
    />
  );
  const amount = (name = "amount", label = "Amount (AED)", value = "0") => (
    <Field name={name} label={label} type="number" min={0} value={value} />
  );
  const date = (name = "date", label = "Business date", value = d.today) => (
    <Field name={name} label={label} type="date" value={value} />
  );
  const reason = <Field name="reason" label="Reason / description" />;
  const bname = (id: string) => d.branches.find((b) => b.id === id)?.name ?? id;
  const cash = d.accounts.filter((a) => a.kind === "cash");
  const hasMore = [
    d.suppliers,
    d.expenses,
    d.entries,
    d.approvals,
    d.shifts,
    d.closings,
  ].some((rows) => rows.length > 50);
  return (
    <Shell
      name={ctx.tenant.name}
      user={user.name}
      section={section}
      links={workspaceLinks(tenantId, role)}
      color={ctx.tenant.color}
      appearance={user.appearance}
      logo={ctx.tenant.logo ? `/t/${tenantId}/logo` : undefined}
    >
      <Heading eyebrow="FINANCIAL OPERATIONS" title={titles[section]} />
      {!edit && <p className="notice">This workspace is read-only.</p>}
      <form className="filters" method="get">
        <input
          name="q"
          placeholder="Search"
          aria-label="Search"
          defaultValue={query.q}
        />
        <Select
          label="Branch filter"
          name="branch"
          optional
          options={d.branches}
          value={query.branch}
        />
        <button className="secondary">Filter</button>
        <Link href={base}>Reset</Link>
      </form>
      {section === "suppliers" && (
        <>
          <Panel title="Supplier directory">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Phone</th>
                    <th>Email</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {d.suppliers.slice(0, 50).map((s) => (
                    <tr key={s.id}>
                      <td>
                        <Link href={`${base}?id=${s.id}`}>{s.name}</Link>
                      </td>
                      <td>{s.phone}</td>
                      <td>{s.email}</td>
                      <td>{s.active ? "Active" : "Archived"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          {manage && (
            <Panel title={d.supplier ? "Edit supplier" : "Add supplier"}>
              {form(
                "supplier.save",
                "Save supplier",
                <>
                  <Field
                    name="name"
                    label="Supplier name"
                    value={d.supplier?.name}
                  />
                  <Field
                    name="email"
                    label="Email"
                    type="email"
                    required={false}
                    value={d.supplier?.email}
                  />
                  <Field
                    name="phone"
                    label="Phone"
                    required={false}
                    value={d.supplier?.phone}
                  />
                  <Field
                    name="address"
                    label="Address"
                    required={false}
                    value={d.supplier?.address}
                  />
                  <Field
                    name="taxNumber"
                    label="TRN"
                    required={false}
                    value={d.supplier?.taxNumber}
                  />
                  <Field
                    name="notes"
                    label="Notes"
                    required={false}
                    value={d.supplier?.notes}
                  />
                  <label className="field">
                    Status
                    <select
                      name="active"
                      defaultValue={
                        d.supplier?.active === false ? "false" : "true"
                      }
                    >
                      <option value="true">Active</option>
                      <option value="false">Archived</option>
                    </select>
                  </label>
                </>,
                d.supplier?.id,
              )}
            </Panel>
          )}
          {d.supplier && (
            <Panel
              title={`${d.supplier.name} — statement`}
              description="Only permitted branches are included. Draft bills are excluded from the payable total."
            >
              <p>
                Outstanding:{" "}
                <strong>
                  {money(
                    Number(
                      d.expenses
                        .filter((e) => e.status === "approved")
                        .reduce((s, e) => s.plus(e.due), decimal(0)),
                    ),
                  )}
                </strong>
              </p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Bill</th>
                      <th>Date</th>
                      <th>Status</th>
                      <th>Total</th>
                      <th>Outstanding</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.expenses.map((e) => (
                      <tr key={e.id}>
                        <td>
                          <Link href={`/t/${tenantId}/expenses?id=${e.id}`}>
                            {e.number}
                          </Link>
                        </td>
                        <td>{e.billDate}</td>
                        <td>{e.status}</td>
                        <td>{money(Number(e.total))}</td>
                        <td>
                          {e.status === "approved" ? money(Number(e.due)) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>Payments and corrections</p>
              {d.payments.map((p) => (
                <p key={p.id}>
                  {p.date} · {p.reference} · {money(Number(p.amount))}
                </p>
              ))}
              {d.credits.map((c) => (
                <p key={c.id}>
                  {c.date} · Credit · {money(Number(c.total))} · {c.reason}
                </p>
              ))}
            </Panel>
          )}
        </>
      )}
      {section === "expenses" && (
        <>
          <Panel title="Expense register">
            <Link className="secondary" href={`${base}?id=new`}>
              New expense
            </Link>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Number</th>
                    <th>Description</th>
                    <th>Branch</th>
                    <th>Status</th>
                    <th>Total</th>
                    <th>Unpaid</th>
                  </tr>
                </thead>
                <tbody>
                  {d.expenses.slice(0, 50).map((e) => (
                    <tr key={e.id}>
                      <td>
                        <Link href={`${base}?id=${e.id}`}>{e.number}</Link>
                      </td>
                      <td>{e.description}</td>
                      <td>{bname(e.branchId)}</td>
                      <td>
                        <Badge>{e.status}</Badge>
                      </td>
                      <td>{money(Number(e.total))}</td>
                      <td>{money(Number(e.due))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          {manage &&
            (!d.expense ||
              ["draft", "rejected"].includes(d.expense.status)) && (
              <Panel title={d.expense ? "Edit expense" : "New expense"}>
                {form(
                  "expense.save",
                  "Save expense draft",
                  <>
                    {branch(d.expense?.branchId)}
                    <Select
                      label="Supplier"
                      name="supplierId"
                      options={d.suppliers}
                      value={d.expense?.supplierId}
                    />
                    <Select
                      label="Category"
                      name="categoryId"
                      options={d.categories}
                      value={d.expense?.categoryId}
                    />
                    <Field
                      label="Supplier bill reference"
                      name="reference"
                      value={d.expense?.reference}
                    />
                    <Field
                      label="Description"
                      name="description"
                      value={d.expense?.description}
                    />
                    {date("billDate", "Bill date", d.expense?.billDate)}
                    <Field
                      label="Due date"
                      name="dueDate"
                      type="date"
                      required={false}
                      value={d.expense?.dueDate ?? ""}
                    />
                    {amount(
                      "net",
                      "Net amount (AED)",
                      d.expense?.net.toFixed(2),
                    )}
                    {amount(
                      "tax",
                      "VAT amount on supplier bill (AED)",
                      d.expense?.tax.toFixed(2),
                    )}
                    {can(role, "costs.view") && (
                      <Select
                        label="Job cost (optional)"
                        name="jobId"
                        optional
                        options={d.jobs.map((j) => ({
                          id: j.id,
                          name: `${bname(j.branchId)} · ${j.title}`,
                        }))}
                        value={d.expense?.jobId ?? ""}
                      />
                    )}
                  </>,
                  d.expense?.id,
                )}
              </Panel>
            )}
          {d.expense && (
            <Panel
              title={`${d.expense.number} · ${d.expense.status}`}
              description={d.expense.description}
            >
              <p>
                Total {money(Number(d.expense.total))} · Outstanding{" "}
                {money(Number(d.expenseBalance))} · {d.expense.billDate}
              </p>
              {manage && ["draft", "rejected"].includes(d.expense.status) && (
                <>
                  {can(role, "documents.view") &&
                    form(
                      "expense.upload",
                      "Attach document",
                      <label className="field">
                        Receipt / supplier bill
                        <input
                          type="file"
                          name="file"
                          accept="application/pdf,image/png,image/jpeg"
                          required
                        />
                      </label>,
                      d.expense.id,
                    )}
                  {form(
                    "expense.submit",
                    "Submit for approval",
                    null,
                    d.expense.id,
                  )}
                </>
              )}
              {d.files.map((a) => (
                <p key={a.id}>
                  <a href={`/t/${tenantId}/expense-files/${a.id}`}>{a.name}</a>
                </p>
              ))}
              {manage && d.expense.status === "approved" && (
                <>
                  <h3>Partial or full payment</h3>
                  {form(
                    "expense.pay",
                    "Record supplier payment",
                    <>
                      {accounts()}
                      {amount()}
                      {date()}
                      <Field name="reference" label="Payment reference" />
                    </>,
                    d.expense.id,
                  )}
                  <h3>Supplier credit correction</h3>
                  {form(
                    "expense.credit",
                    "Request expense credit",
                    <>
                      {amount("net", "Net credit (AED)")}
                      {amount("tax", "VAT credit (AED)")}
                      {date()}
                      {reason}
                    </>,
                    d.expense.id,
                  )}
                </>
              )}
              {d.payments.map((p) => (
                <div key={p.id} className="finance-record">
                  <p>
                    {p.date} · {p.reference} · {money(Number(p.amount))}
                  </p>
                  {manage &&
                    p.amount.gt(0) &&
                    !d.payments.some((r) => r.reversedId === p.id) &&
                    form(
                      "expense.reverse",
                      "Reverse payment",
                      <>
                        {date()}
                        {reason}
                      </>,
                      p.id,
                    )}
                </div>
              ))}
              {d.credits.map((c) => (
                <p key={c.id}>
                  Credit {money(Number(c.total))} · {c.date} · {c.reason}
                </p>
              ))}
            </Panel>
          )}
          {manage && (
            <Panel title="Expense categories">
              {d.categories.map((c) => (
                <Badge key={c.id}>{c.name}</Badge>
              ))}
              {form(
                "category.save",
                "Add category",
                <Field name="name" label="Category name" />,
              )}
            </Panel>
          )}
        </>
      )}
      {section === "accounts" && (
        <>
          <Stats
            items={["cash", "bank", "card"].map((kind) => ({
              label:
                kind === "card"
                  ? "Card clearing"
                  : kind === "cash"
                    ? "Cash"
                    : "Bank",
              value: money(
                Number(
                  d.balances
                    .filter((a) => a.kind === kind)
                    .reduce((s, a) => s.plus(a.balance), decimal(0)),
                ),
              ),
              note: "Across permitted branches",
            }))}
          />
          <Panel title="Accounts">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Branch</th>
                    <th>Type</th>
                    <th>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {d.balances.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <Link href={`${base}?id=${a.id}`}>{a.name}</Link>
                      </td>
                      <td>{bname(a.branchId)}</td>
                      <td>{a.kind}</td>
                      <td>{money(Number(a.balance))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          {manage && (
            <div className="two-col">
              <Panel title="Add account & opening balance">
                {form(
                  "account.create",
                  "Create account",
                  <>
                    {branch()}
                    <Field name="name" label="Account name" />
                    <label className="field">
                      Account type
                      <select name="kind">
                        <option value="cash">Cash drawer</option>
                        <option value="bank">Bank</option>
                        <option value="card">Card clearing</option>
                      </select>
                    </label>
                    {amount()}
                    {date()}
                    {reason}
                  </>,
                )}
              </Panel>
              <Panel
                title="Record direct income"
                description="For income not already recorded as a customer receipt. Do not enter invoice collections twice."
              >
                {form(
                  "income.create",
                  "Record income",
                  <>
                    {accounts()}
                    {amount()}
                    {date()}
                    {reason}
                  </>,
                )}
              </Panel>
              <Panel title="Transfer funds">
                {form(
                  "account.transfer",
                  "Record transfer",
                  <>
                    {accounts("fromId", "From account")}
                    {accounts("toId", "To account")}
                    {amount()}
                    {date()}
                    {reason}
                  </>,
                )}
              </Panel>
            </div>
          )}
          <Panel title="Movement history">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Account</th>
                    <th>Type</th>
                    <th>Description</th>
                    <th>Movement</th>
                    <th>Correction</th>
                  </tr>
                </thead>
                <tbody>
                  {d.entries.slice(0, 50).map((e) => (
                    <tr key={e.id}>
                      <td>{e.date}</td>
                      <td>
                        {d.accounts.find((a) => a.id === e.accountId)?.name}
                      </td>
                      <td>{e.sourceType}</td>
                      <td>{e.reason}</td>
                      <td>{money(Number(e.amount))}</td>
                      <td>
                        {manage && e.sourceType === "income" && (
                          <details>
                            <summary>Reverse</summary>
                            {form(
                              "income.reverse",
                              "Reverse income",
                              <>
                                {date()}
                                {reason}
                              </>,
                              e.id,
                            )}
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          {manage && (
            <Panel title="Transfers">
              {d.transfers.map((t) => (
                <details key={t.id}>
                  <summary>
                    {t.date} · {money(Number(t.amount))} · {t.reason}
                  </summary>
                  {!t.reversedId &&
                    !d.transfers.some((r) => r.reversedId === t.id) &&
                    form(
                      "transfer.reverse",
                      "Reverse transfer",
                      <>
                        {date()}
                        {reason}
                      </>,
                      t.id,
                    )}
                </details>
              ))}
            </Panel>
          )}
        </>
      )}
      {section === "approvals" && (
        <Panel
          title="Approval queue"
          description="A requester cannot approve their own work. Owners can explicitly override with a recorded reason."
        >
          {!d.approvals.length && <p>No requests found.</p>}
          {d.approvals.slice(0, 50).map((a) => (
            <article className="finance-record" key={a.id}>
              <h3>
                {approvalLabels[a.kind] ?? a.kind} <Badge>{a.status}</Badge>
              </h3>
              <p>
                {bname(a.branchId)} · Requested{" "}
                {a.createdAt.toLocaleString("en-GB", {
                  timeZone: "Asia/Dubai",
                })}
              </p>
              <ApprovalDetails kind={a.kind} payload={a.payload} />
              {a.kind.startsWith("expense") && (
                <Link href={`/t/${tenantId}/expenses?id=${a.targetId}`}>
                  View expense
                </Link>
              )}
              {a.reason && <p>Review reason: {a.reason}</p>}
              {a.status === "submitted" &&
                can(role, approvalPermission(a.kind)) &&
                form(
                  "approval.review",
                  "Save decision",
                  <>
                    <label className="field">
                      Decision
                      <select name="status">
                        <option value="approved">Approve</option>
                        <option value="rejected">Reject</option>
                      </select>
                    </label>
                    {reason}
                    {role.owner && (
                      <label>
                        <input type="checkbox" name="ownerOverride" /> Owner
                        override for self-approval (audited)
                      </label>
                    )}
                  </>,
                  a.id,
                )}
            </article>
          ))}
        </Panel>
      )}
      {section === "closing" && (
        <>
          {can(role, "closing.manage") && (
            <Panel title="Open your shift">
              {form(
                "shift.open",
                "Open shift",
                <Select
                  label="Cash drawer"
                  name="accountId"
                  options={cash.map((a) => ({
                    id: a.id,
                    name: `${bname(a.branchId)} · ${a.name}`,
                  }))}
                />,
              )}
            </Panel>
          )}
          <Panel title="Cash shifts">
            {d.shifts.slice(0, 50).map((s) => (
              <article className="finance-record" key={s.id}>
                <h3>
                  {s.date} ·{" "}
                  {d.accounts.find((a) => a.id === s.accountId)?.name}{" "}
                  <Badge>{s.status}</Badge>
                </h3>
                <p>
                  Opening {money(Number(s.opening))} · Expected{" "}
                  {s.expected === null
                    ? "Pending count"
                    : money(Number(s.expected))}{" "}
                  · Counted{" "}
                  {s.counted === null ? "—" : money(Number(s.counted))} ·
                  Difference{" "}
                  {s.discrepancy === null ? "—" : money(Number(s.discrepancy))}
                </p>
                {s.reason && <p>{s.reason}</p>}
                {can(role, "closing.manage") &&
                  s.cashierId === ctx.userId &&
                  ["open", "rejected"].includes(s.status) &&
                  form(
                    "shift.submit",
                    "Submit cash count",
                    <>
                      {amount("counted", "Counted cash (AED)")}
                      <Field
                        name="reason"
                        label="Discrepancy reason (required if cash differs)"
                        required={false}
                      />
                    </>,
                    s.id,
                  )}
              </article>
            ))}
          </Panel>
          {can(role, "closing.approve") && (
            <Panel
              title="Close business day"
              description="All shifts and expenses through this date must be resolved. Submission freezes the period until the review is complete."
            >
              {form(
                "closing.submit",
                "Submit daily closing",
                <>
                  {branch()}
                  {date()}
                  <Field name="reason" label="Closing notes" required={false} />
                </>,
              )}
            </Panel>
          )}
          <Panel title="Closing history">
            {d.closings.slice(0, 50).map((c) => (
              <details key={c.id}>
                <summary>
                  {c.date} · {bname(c.branchId)} · {c.status}
                </summary>
                <ClosingSummary snapshot={c.snapshot} />
                {can(role, "closing.reopen") &&
                  c.status === "approved" &&
                  form("closing.reopen", "Reopen period", reason, c.id)}
              </details>
            ))}
          </Panel>
        </>
      )}
      <div className="pagination">
        {d.page > 1 && (
          <Link
            href={`${base}?${new URLSearchParams({ ...query, page: String(d.page - 1) } as Record<string, string>)}`}
          >
            Previous
          </Link>
        )}
        <span>Page {d.page}</span>
        {hasMore && (
          <Link
            href={`${base}?${new URLSearchParams({ ...query, page: String(d.page + 1) } as Record<string, string>)}`}
          >
            Next
          </Link>
        )}
      </div>
    </Shell>
  );
}
