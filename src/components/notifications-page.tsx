import { randomUUID } from "node:crypto";
import { requireUser, tenantAccess } from "@/lib/auth";
import { branchWhere } from "@/lib/operation-access";
import { can } from "@/lib/permissions";
import { workspaceLinks } from "@/lib/navigation";
import { workflowSettings } from "@/lib/workflow-settings";
import { operate } from "@/app/operations-actions";
import { Shell, Heading, Panel, Field, Hidden, dates } from "./ui";
import { Form } from "./form";
import { NotificationComposer } from "./notification-composer";
export async function NotificationsPage({ tenantId }: { tenantId: string }) {
  const user = await requireUser();
  const data = await tenantAccess(
    tenantId,
    "notifications.send",
    false,
    async (tx, ctx) => ({
      ctx,
      assets: can(ctx.role, "documents.view")
        ? await tx.asset.findMany({
            where: { tenantId, jobId: null },
            select: { id: true, name: true, customerId: true },
            take: 100,
          })
        : [],
      rows: await tx.notification.findMany({
        where: { tenantId, ...branchWhere(ctx) },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      customers: await tx.customer.findMany({
        where: { tenantId, active: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      branches: await tx.branch.findMany({
        where: {
          tenantId,
          active: true,
          ...(!ctx.role.owner ? { id: { in: ctx.member.branchIds } } : {}),
        },
        select: { id: true, name: true },
      }),
      bills: await tx.bill.findMany({
        where: {
          tenantId,
          ...branchWhere(ctx),
          OR: [
            ...(can(ctx.role, "quotes.view") ? [{ kind: "quote" }] : []),
            ...(can(ctx.role, "invoices.view") ? [{ kind: "invoice" }] : []),
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      receipts: can(ctx.role, "payments.view")
        ? await tx.receipt.findMany({
            where: { tenantId, ...branchWhere(ctx) },
            orderBy: { createdAt: "desc" },
            take: 100,
          })
        : [],
    }),
  );
  const t = data.ctx.tenant,
    cfg = workflowSettings(t.workflowSettings);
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
      links={workspaceLinks(tenantId, data.ctx.role)}
      section="notifications"
    >
      <Heading eyebrow="Communication" title="Notifications" />
      <Panel
        title="Send email"
        description="Messages use the customer's saved email address. Delivery requires configured SMTP and the notification worker."
      >
        <Form action={operate} className="grid-form" label="Queue email">
          {fields("notification.queue")}
          <NotificationComposer
            assets={data.assets}
            customers={data.customers}
            branches={data.branches}
            records={[
              ...data.bills.map((b) => ({
                id: b.id,
                kind: b.kind,
                label: b.number ?? "Draft",
                customerId: b.customerId,
                branchId: b.branchId,
              })),
              ...data.receipts.map((r) => ({
                id: r.id,
                kind: "receipt",
                label: r.number,
                customerId: r.customerId,
                branchId: r.branchId,
              })),
            ]}
          />
        </Form>
      </Panel>
      <Panel title="Delivery history">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Recipient</th>
                <th>Subject</th>
                <th>Status</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((n) => (
                <tr key={n.id}>
                  <td>{dates(n.createdAt)}</td>
                  <td>{n.recipient}</td>
                  <td>{n.subject}</td>
                  <td>{n.status}</td>
                  <td>
                    {n.error}
                    {["failed", "sending"].includes(n.status) && (
                      <Form action={operate} label="Retry email">
                        {fields("notification.retry", n.id)}
                        <label className="check">
                          <input type="checkbox" required name="confirmed" />I
                          checked delivery; resend this message.
                        </label>
                      </Form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      {can(data.ctx.role, "settings.manage") && (
        <Panel title="Dates and reminders">
          <Form action={operate} className="grid-form">
            {fields("workflow.settings")}
            <Field
              label="Quotation validity (days)"
              name="quoteDays"
              type="number"
              value={String(cfg.quoteDays)}
            />
            <Field
              label="Invoice due (days)"
              name="invoiceDays"
              type="number"
              value={String(cfg.invoiceDays)}
            />
            <Field
              label="Quote reminder days before expiry"
              name="quoteReminders"
              value={cfg.quoteReminders.join(",")}
            />
            <Field
              label="Invoice reminder days overdue"
              name="invoiceReminders"
              value={cfg.invoiceReminders.join(",")}
            />
            <Field
              label="Expiry reminder days before expiry"
              name="expiryReminders"
              value={cfg.expiryReminders.join(",")}
            />
            <label className="check">
              <input
                name="automaticEmail"
                type="checkbox"
                defaultChecked={cfg.automaticEmail}
              />
              Enable automatic customer email
            </label>
          </Form>
        </Panel>
      )}
    </Shell>
  );
}
