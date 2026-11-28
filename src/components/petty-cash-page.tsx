import { decimal } from "@/lib/billing";
import { randomUUID } from "node:crypto";
import { tenantAccess, requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { workspaceLinks } from "@/lib/navigation";
import { centralAccount } from "@/lib/petty-cash";
import { accountBalance, today } from "@/lib/finance-ledger";
import { operate } from "@/app/operations-actions";
import { Shell, Heading, Panel, Hidden, Field, money } from "./ui";
import { Form } from "./form";
export async function PettyCashPage({ tenantId }: { tenantId: string }) {
  const user = await requireUser();
  const d = await tenantAccess(
    tenantId,
    "pettycash.manage",
    false,
    async (tx, ctx) => {
      const existing = await tx.moneyAccount.findFirst({
        where: { tenantId, central: true },
      });
      const account = existing ? await centralAccount(tx, ctx) : null;
      if (!account && !ctx.role.owner)
        throw Error("The owner must configure central petty cash first");
      return {
        ctx,
        account,
        balance: account
          ? await accountBalance(tx, tenantId, account.id)
          : null,
        branches: await tx.branch.findMany({
          where: { tenantId, active: true },
          select: { id: true, name: true },
        }),
        members: ctx.role.owner
          ? await tx.membership.findMany({
              where: { tenantId, active: true },
              include: { user: { select: { id: true, name: true } } },
            })
          : [],
        suppliers: await tx.supplier.findMany({
          where: { tenantId, active: true },
          select: { id: true, name: true },
        }),
        categories: await tx.expenseCategory.findMany({
          where: { tenantId, active: true },
        }),
        expenses: account
          ? await tx.expense.findMany({
              where: { tenantId, centralAccountId: account.id },
              orderBy: { createdAt: "desc" },
              take: 100,
            })
          : [],
        payments: account
          ? await tx.expensePayment.groupBy({
              by: ["expenseId"],
              where: { tenantId, accountId: account.id },
              _sum: { amount: true },
            })
          : [],
        shifts: account
          ? await tx.cashShift.findMany({
              where: {
                tenantId,
                accountId: account.id,
                status: { in: ["open", "rejected", "submitted"] },
              },
              orderBy: { createdAt: "desc" },
            })
          : [],
        accounts: can(ctx.role, "finance.manage")
          ? await tx.moneyAccount.findMany({
              where: {
                tenantId,
                active: true,
                central: false,
                ...(!ctx.role.owner
                  ? { branchId: { in: ctx.member.branchIds } }
                  : {}),
              },
            })
          : [],
      };
    },
  );
  const t = d.ctx.tenant;
  const fields = (op: string, id?: string) => (
    <>
      <Hidden name="tenantId" value={tenantId} />
      <Hidden name="op" value={op} />
      <Hidden name="requestKey" value={randomUUID()} />
      {id && <Hidden name="id" value={id} />}
    </>
  );
  return (
    <Shell
      name={t.name}
      user={user.name}
      appearance={user.appearance}
      color={t.color}
      links={workspaceLinks(tenantId, d.ctx.role)}
      section="petty-cash"
    >
      <Heading eyebrow="Finance" title="Central petty cash" />
      {d.account && (
        <>
          <Panel
            title={`Balance · ${money(Number(d.balance))}`}
            description="Separate from customer collections. Expenses remain attributed to the selected branch."
          >
            {!d.shifts.length ? (
              <Form action={operate} label="Open cash shift">
                {fields("petty.open")}
              </Form>
            ) : (
              d.shifts.map((s) => (
                <div key={s.id}>
                  <p>
                    {s.date} · {s.status} · Opening {money(Number(s.opening))}
                  </p>
                  {s.cashierId === user.id && s.status !== "submitted" && (
                    <Form
                      action={operate}
                      className="grid-form"
                      label="Submit cash count"
                    >
                      {fields("petty.close", s.id)}
                      <Field label="Counted cash (AED)" name="counted" />
                      <Field
                        label="Reconciliation note"
                        name="reason"
                        required={false}
                      />
                    </Form>
                  )}
                </div>
              ))
            )}
          </Panel>
          <Panel title="Add petty cash expense">
            <Form action={operate} className="grid-form" label="Save expense">
              {fields("petty.expense")}
              <label className="field">
                Branch attribution
                <select name="branchId">
                  {d.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Payee / supplier
                <select name="supplierId" required>
                  <option value="">Choose supplier</option>
                  {d.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Category
                <select name="categoryId" required>
                  {d.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <Field
                label="Expense date"
                name="billDate"
                type="date"
                value={today()}
              />
              <Field label="Reference" name="reference" />
              <Field label="Description" name="description" />
              <Field label="Amount excluding VAT" name="net" />
              <Field label="VAT amount" name="tax" value="0" />
            </Form>
          </Panel>
          <Panel title="Expenses">
            {d.expenses.map((e) => (
              <details key={e.id}>
                <summary>
                  {e.number} · {e.description} · {money(Number(e.total))} ·{" "}
                  {e.status}
                </summary>
                <p>{d.branches.find((b) => b.id === e.branchId)?.name}</p>
                {["draft", "rejected"].includes(e.status) && (
                  <>
                    <Form action={operate} label="Upload attachment">
                      {fields("petty.upload", e.id)}
                      <input
                        type="file"
                        name="file"
                        accept="application/pdf,image/png,image/jpeg"
                        required
                      />
                    </Form>
                    <Form action={operate} label="Submit for approval">
                      {fields("petty.submit", e.id)}
                    </Form>
                  </>
                )}
                {e.status === "approved" &&
                  Number(e.total) >
                    Number(
                      d.payments.find((p) => p.expenseId === e.id)?._sum
                        .amount ?? 0,
                    ) && (
                    <Form
                      action={operate}
                      className="grid-form"
                      label="Pay from petty cash"
                    >
                      {fields("petty.pay", e.id)}
                      <Field
                        label="Amount"
                        name="amount"
                        value={decimal(e.total)
                          .minus(
                            d.payments.find((p) => p.expenseId === e.id)?._sum
                              .amount ?? 0,
                          )
                          .toFixed(2)}
                      />
                      <Field
                        label="Payment date"
                        name="date"
                        type="date"
                        value={today()}
                      />
                      <Field label="Payment reference" name="reference" />
                    </Form>
                  )}
              </details>
            ))}
          </Panel>
          {can(d.ctx.role, "finance.manage") && (
            <Panel title="Replenish petty cash">
              <Form
                action={operate}
                className="grid-form"
                label="Transfer funds"
              >
                {fields("account.transfer")}
                <Hidden name="toId" value={d.account.id} />
                <label className="field">
                  Funding account
                  <select name="fromId" required>
                    {d.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Field label="Amount (AED)" name="amount" />
                <Field
                  label="Transfer date"
                  name="date"
                  type="date"
                  value={today()}
                />
                <Field label="Reason" name="reason" />
              </Form>
            </Panel>
          )}
        </>
      )}
      {d.ctx.role.owner && (
        <Panel title="Central account setup">
          <Form action={operate} label="Save operators">
            {fields("petty.configure")}
            <label className="field">
              Home branch
              <select name="branchId" defaultValue={d.account?.branchId}>
                {d.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Designated staff also need the “Operate central petty cash”
              permission and document access for attachments.
            </p>
            {d.members.map((m) => (
              <label className="check" key={m.id}>
                <input
                  type="checkbox"
                  name="operatorIds"
                  value={m.userId}
                  defaultChecked={d.account?.operatorIds.includes(m.userId)}
                />
                {m.user.name}
              </label>
            ))}
          </Form>
        </Panel>
      )}
    </Shell>
  );
}
