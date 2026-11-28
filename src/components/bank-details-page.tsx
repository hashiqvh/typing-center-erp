import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireUser, tenantAccess } from "@/lib/auth";
import { writable } from "@/lib/permissions";
import { workspaceLinks } from "@/lib/navigation";
import { operate } from "@/app/operations-actions";
import { Shell, Heading, Panel, Field, Hidden, Badge } from "./ui";
import { Form } from "./form";
export async function BankDetailsPage({
  tenantId,
  id,
}: {
  tenantId: string;
  id?: string;
}) {
  const user = await requireUser();
  const { ctx, banks } = await tenantAccess(
    tenantId,
    "settings.manage",
    false,
    async (tx, ctx) => ({
      ctx,
      banks: await tx.bankDetail.findMany({
        where: { tenantId },
        orderBy: [{ isDefault: "desc" }, { bankName: "asc" }],
      }),
    }),
  );
  const t = ctx.tenant,
    b = banks.find((b) => b.id === id),
    base = `/t/${tenantId}/bank-details`;
  return (
    <Shell
      name={t.name}
      user={user.name}
      appearance={user.appearance}
      color={t.color}
      section="bank-details"
      links={workspaceLinks(tenantId, ctx.role)}
    >
      <Heading eyebrow="ACCOUNT" title="Bank details">
        <Link className="secondary" href={base}>
          Add bank account
        </Link>
      </Heading>
      <Panel title="Payment accounts">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bank / account holder</th>
                <th>Account number / IBAN</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {banks.map((bank) => (
                <tr key={bank.id}>
                  <td>
                    {bank.bankName}
                    <br />
                    <small>{bank.accountHolder}</small>
                  </td>
                  <td>
                    {bank.accountNumber}
                    <br />
                    {bank.iban}
                  </td>
                  <td>
                    <Badge tone="neutral">
                      {!bank.active
                        ? "Archived"
                        : bank.isDefault
                          ? "Default"
                          : "Active"}
                    </Badge>
                  </td>
                  <td>
                    <Link href={`${base}?id=${bank.id}`}>Edit</Link>
                  </td>
                </tr>
              ))}
              {!banks.length && (
                <tr>
                  <td colSpan={4}>
                    Add a bank account to include payment details on quotations
                    and invoices.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
      <Panel title={b ? "Edit bank account" : "New bank account"}>
        <Form
          key={b?.id ?? "new"}
          action={operate}
          className="grid-form"
          label="Save bank account"
          disabled={!writable(t)}
          resetFieldsOnSuccess={!b}
          showResultLink={false}
        >
          <Hidden name="op" value="bank.save" />
          <Hidden name="tenantId" value={tenantId} />
          <Hidden name="requestKey" value={randomUUID()} />
          {b && <Hidden name="id" value={b.id} />}
          <Field
            label="Bank name"
            name="bankName"
            value={b?.bankName}
            required
          />
          <Field
            label="Account holder name"
            name="accountHolder"
            value={b?.accountHolder}
            required
          />
          <Field
            label="Account number"
            required={false}
            name="accountNumber"
            value={b?.accountNumber}
          />
          <Field required={false} label="IBAN" name="iban" value={b?.iban} />
          <Field
            required={false}
            label="SWIFT / BIC (optional)"
            name="swift"
            value={b?.swift}
          />
          <label className="field">
            Status
            <select name="active" defaultValue={String(b?.active ?? true)}>
              <option value="true">Active</option>
              <option value="false">Archived</option>
            </select>
          </label>
          <label className="field">
            Default for new documents
            <select
              name="isDefault"
              defaultValue={String(b?.isDefault ?? false)}
            >
              <option value="false">No</option>
              <option value="true">Yes</option>
            </select>
          </label>
          <p className="muted full">
            Enter an account number or IBAN. Archiving an account keeps
            previously issued documents intact.
          </p>
        </Form>
      </Panel>
    </Shell>
  );
}
