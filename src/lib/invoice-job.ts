import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { checkBill, permitted } from "./operation-access";
import { can } from "./permissions";
import { json } from "./ledger";
import type { BillLine } from "./billing";
import { jobWorkflow, type JobItem } from "./job-workflow";
export async function createInvoiceJob(
  tx: Tx,
  ctx: TenantContext,
  invoiceId: string,
  assigneeId: string,
) {
  permitted(ctx, "jobs.manage");
  const bill = await checkBill(tx, ctx, invoiceId);
  if (bill.kind !== "invoice" || bill.status !== "issued")
    throw Error("Create a job from an issued invoice");
  // Lock the invoice so different request keys cannot create duplicate jobs.
  await tx.$queryRaw`SELECT id FROM "Bill" WHERE id=${bill.id} AND "tenantId"=${ctx.tenant.id} FOR UPDATE`;
  const existing = await tx.job.findFirst({
    where: { tenantId: ctx.tenant.id, billId: bill.id, parentJobId: null },
  });
  if (existing) return existing;
  if (assigneeId !== ctx.userId) permitted(ctx, "jobs.assign");
  const member = await tx.membership.findFirstOrThrow({
    where: { tenantId: ctx.tenant.id, userId: assigneeId, active: true },
    include: { role: true },
  });
  if (
    !can(member.role, "jobs.manage") ||
    (!member.role.owner && !member.branchIds.includes(bill.branchId))
  )
    throw Error("Choose an authorized employee in this branch");
  const lines = bill.lines as BillLine[];
  const services = await tx.service.findMany({
    where: {
      tenantId: ctx.tenant.id,
      id: { in: lines.flatMap((l) => (l.serviceId ? [l.serviceId] : [])) },
    },
  });
  const items: JobItem[] = lines.map((l, i) => ({
    key: String(i + 1),
    name: l.description,
    serviceId: l.serviceId,
    quantity: String(l.quantity),
    documents: services.find((s) => s.id === l.serviceId)?.checklist ?? [],
  }));
  const configured = await tx.applicationWorkflow.findMany({
    where: {
      tenantId: ctx.tenant.id,
      serviceId: { in: services.map((s) => s.id) },
    },
  });
  const workflow = [
    ...new Set([...jobWorkflow, ...configured.flatMap((w) => w.statuses)]),
  ];
  const job = await tx.job.create({
    data: {
      tenantId: ctx.tenant.id,
      branchId: bill.branchId,
      customerId: bill.customerId,
      applicantRecordId: bill.applicantRecordId,
      billId: bill.id,
      serviceId: lines.find((l) => l.serviceId)?.serviceId ?? null,
      assigneeId,
      title: `Job · ${bill.number}`,
      status: jobWorkflow[0],
      workflow: json(workflow),
      items: json(items),
      checklist: json(
        items.flatMap((item) =>
          item.documents.map((name) => ({
            name: `${item.key}: ${name}`,
            done: false,
          })),
        ),
      ),
    },
  });
  await tx.jobEvent.create({
    data: {
      tenantId: ctx.tenant.id,
      jobId: job.id,
      actorId: ctx.userId,
      status: job.status,
      note: `Created from invoice ${bill.number}; all ${items.length} items included.`,
    },
  });
  return job;
}
