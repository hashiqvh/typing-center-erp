import { queueNotification } from "./notifications";
import { settingsSchema } from "./workflow-settings";
import { openPeriod, today } from "./finance-ledger";
import { requestApproval } from "./finance-operations";
import { z } from "zod";
import type { Tx } from "./db";
import { audit } from "./db";
import type { TenantContext } from "./auth";
import { can, type Permission } from "./permissions";
import {
  checkBranch,
  checkCustomer,
  checkBill,
  permitted,
} from "./operation-access";
import { amountSchema, decimal, creditLines, type BillLine } from "./billing";
import { catalogLines } from "./catalog-lines";
import type { PackageItem } from "./service-packages";
import { json, due, available, nextNumber, releaseOverpayment } from "./ledger";
export const defaultWorkflow = [
  "Documents Pending",
  "Documents Received",
  "Submitted",
  "Under Processing",
  "Approved",
  "Rejected",
  "Completed",
  "Delivered",
];
export const blueprintPermissions: Record<string, Permission> = {
  "credit.transfer": "credit.transfer",
  "notification.queue": "notifications.send",
  "notification.retry": "notifications.send",
  "workflow.settings": "settings.manage",
  "invoice.cancel": "invoices.cancel",
  "customer.delete": "customers.delete",
  "applicant.save": "customers.edit",
  "service.price": "services.manage",
  "workflow.save": "settings.manage",
  "document.clone": "dashboard.view",
};
const value = (f: FormData, key: string, required = false) =>
  z
    .string()
    .trim()
    .min(required ? 1 : 0)
    .max(250)
    .parse(f.get(key) ?? "");
export async function runBlueprint(
  tx: Tx,
  ctx: TenantContext,
  op: string,
  f: FormData,
) {
  const tenantId = ctx.tenant.id;
  if (op === "credit.transfer") {
    const receipt = await tx.receipt.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: value(f, "receiptId", true) } },
    });
    await checkBranch(tx, ctx, receipt.branchId);
    const invoice = await checkBill(tx, ctx, value(f, "invoiceId", true));
    if (
      invoice.kind !== "invoice" ||
      invoice.status !== "issued" ||
      invoice.customerId !== receipt.customerId ||
      invoice.branchId === receipt.branchId
    )
      throw Error(
        "Select an issued invoice for this customer in a different authorized branch",
      );
    await openPeriod(tx, ctx, receipt.branchId, today());
    await openPeriod(tx, ctx, invoice.branchId, today());
    const amount = amountSchema.parse(value(f, "amount", true)),
      reason = value(f, "reason", true);
    if (
      decimal(amount).lte(0) ||
      decimal(amount).gt(await available(tx, tenantId, receipt.id)) ||
      decimal(amount).gt(await due(tx, tenantId, invoice.id))
    )
      throw Error("Amount exceeds available credit or invoice balance");
    await tx.creditTransfer.create({
      data: {
        tenantId,
        receiptId: receipt.id,
        invoiceId: invoice.id,
        amount,
        reason,
        createdBy: ctx.userId,
      },
    });
    await tx.allocation.create({
      data: {
        tenantId,
        receiptId: receipt.id,
        invoiceId: invoice.id,
        amount,
        reason: `Cross-branch credit: ${reason}`,
      },
    });
    return {
      success:
        "Credit transferred and allocated. No cash movement was recorded.",
    };
  }
  if (op === "notification.queue") return queueNotification(tx, ctx, f);
  if (op === "notification.retry") {
    const n = await tx.notification.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: value(f, "id", true) } },
    });
    await checkBranch(tx, ctx, n.branchId);
    if (
      !["failed", "sending"].includes(n.status) ||
      f.get("confirmed") !== "on"
    )
      throw Error("Confirm delivery was checked before retrying");
    if (
      n.status === "sending" &&
      n.scheduledAt.getTime() > Date.now() - 15 * 60000
    )
      throw Error("Delivery is still in progress; wait before retrying");
    await tx.notification.update({
      where: { id: n.id },
      data: {
        status: "queued",
        scheduledAt: new Date(),
        error: "",
        actorId: ctx.userId,
      },
    });
    return { success: "Email queued for retry." };
  }
  if (op === "workflow.settings") {
    const intervals = (key: string) =>
      String(f.get(key) ?? "")
        .split(",")
        .filter(Boolean)
        .map(Number);
    const settings = settingsSchema.parse({
      quoteDays: Number(f.get("quoteDays")),
      invoiceDays: Number(f.get("invoiceDays")),
      quoteReminders: intervals("quoteReminders"),
      invoiceReminders: intervals("invoiceReminders"),
      expiryReminders: intervals("expiryReminders"),
      automaticEmail: f.get("automaticEmail") === "on",
    });
    if (settings.automaticEmail && !process.env.SMTP_URL)
      throw Error("Configure SMTP before enabling automatic email");
    await tx.tenant.update({
      where: { id: tenantId },
      data: { workflowSettings: json(settings) },
    });
    return { success: "Workflow defaults saved." };
  }
  if (op === "invoice.cancel") {
    const invoice = await checkBill(tx, ctx, value(f, "id", true));
    const reason = value(f, "reason", true),
      settlement = z.enum(["credit", "refund"]).parse(f.get("settlement"));
    if (invoice.kind !== "invoice" || invoice.status !== "issued")
      throw Error("Choose an issued invoice");
    if ((await due(tx, tenantId, invoice.id)).lte(0))
      throw Error(
        "Fully paid or fully credited invoices require the credit-note workflow",
      );
    await openPeriod(tx, ctx, invoice.branchId, today());
    const previous = await tx.bill.findMany({
      where: { tenantId, parentId: invoice.id, kind: "credit" },
    });
    const oldLines = previous.flatMap((b) => b.lines as BillLine[]);
    const quantities = Object.fromEntries(
      (invoice.lines as BillLine[]).map((l) => [
        l.id,
        decimal(l.quantity)
          .minus(
            oldLines
              .filter((c) => c.sourceLineId === l.id)
              .reduce((a, c) => a.plus(c.quantity), decimal(0)),
          )
          .toString(),
      ]),
    );
    const totals = creditLines(
      invoice.lines as BillLine[],
      oldLines,
      quantities,
    );
    const held = await tx.allocation.groupBy({
      by: ["receiptId"],
      where: { tenantId, invoiceId: invoice.id },
      _sum: { amount: true },
    });
    await tx.bill.create({
      data: {
        tenantId,
        createdBy: ctx.userId,
        branchId: invoice.branchId,
        customerId: invoice.customerId,
        kind: "credit",
        status: "issued",
        parentId: invoice.id,
        number: await nextNumber(tx, ctx, invoice.branchId, "credit"),
        lines: json(totals.lines),
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        snapshot: json(invoice.snapshot),
        terms: invoice.terms,
        reason,
        supplyAt: invoice.supplyAt,
        issuedAt: new Date(),
      },
    });
    await releaseOverpayment(tx, ctx, invoice.id);
    if (settlement === "refund")
      for (const h of held)
        if (h._sum.amount?.gt(0))
          await requestApproval(
            tx,
            ctx,
            "receipt.refund",
            h.receiptId,
            invoice.branchId,
            {
              amount: h._sum.amount.toFixed(2),
              reason: `Cancelled ${invoice.number}: ${reason}`,
            },
          );
    await tx.bill.update({
      where: { id: invoice.id },
      data: { status: "cancelled" },
    });
    const jobs = await tx.job.findMany({
      where: { tenantId, billId: invoice.id },
    });
    for (const job of jobs)
      await tx.jobEvent.create({
        data: {
          tenantId,
          jobId: job.id,
          actorId: ctx.userId,
          status: job.status,
          note: `Invoice cancelled. Review government application separately. ${reason}`,
        },
      });
    await audit(
      tx,
      ctx.userId,
      tenantId,
      "invoice.cancel",
      JSON.stringify({ invoiceId: invoice.id, reason, settlement }),
    );
    return {
      success:
        settlement === "refund"
          ? "Invoice cancelled. Refunds await a different approver; funds are reserved."
          : "Invoice cancelled. Payments retained as customer credit.",
      link: `/t/${tenantId}/invoices?id=${invoice.id}`,
    };
  }
  if (op === "customer.delete") {
    const id = value(f, "id", true);
    const customer = await checkCustomer(tx, ctx, id);
    if (f.get("confirmed") !== "on") throw Error("Confirm permanent deletion");
    const linked =
      (await tx.bill.count({ where: { tenantId, customerId: id } })) +
      (await tx.receipt.count({ where: { tenantId, customerId: id } })) +
      (await tx.job.count({
        where: { tenantId, OR: [{ customerId: id }, { applicantId: id }] },
      })) +
      (await tx.customer.count({ where: { tenantId, companyId: id } })) +
      (await tx.asset.count({ where: { tenantId, customerId: id } })) +
      (await tx.applicant.count({ where: { tenantId, customerId: id } })) +
      (await tx.customerDocument.count({
        where: { tenantId, customerId: id },
      })) +
      (await tx.notification.count({ where: { tenantId, customerId: id } }));
    if (linked)
      throw Error(
        "This customer has linked records. Archive the profile instead.",
      );
    await tx.customer.delete({ where: { id } });
    await audit(
      tx,
      ctx.userId,
      tenantId,
      "customer.deleted",
      JSON.stringify({ id, name: customer.name }),
    );
    return {
      success: "Unlinked customer deleted.",
      link: `/t/${tenantId}/customers`,
    };
  }
  if (op === "applicant.save") {
    const customerId = value(f, "customerId", true);
    const customer = await checkCustomer(tx, ctx, customerId);
    if (!customer.active) throw Error("Customer is archived");
    const id = value(f, "id");
    if (id)
      await tx.applicant.findFirstOrThrow({
        where: { id, tenantId, customerId },
      });
    const data = {
      name: value(f, "name", true),
      relationship: value(f, "relationship") || "self",
      ...(can(ctx.role, "documents.view")
        ? { passport: value(f, "passport"), emiratesId: value(f, "emiratesId") }
        : {}),
      active: f.get("active") !== "false",
    };
    // Identity access is independently protected from basic customer access.
    if (data.passport || data.emiratesId) permitted(ctx, "documents.view");
    if (id) await tx.applicant.update({ where: { id }, data });
    else await tx.applicant.create({ data: { ...data, tenantId, customerId } });
    return {
      success: "Applicant saved.",
      link: `/t/${tenantId}/customers?id=${customerId}`,
    };
  }
  if (op === "service.price") {
    const branchId = value(f, "branchId", true),
      serviceId = value(f, "serviceId", true),
      component = value(f, "component", true);
    await checkBranch(tx, ctx, branchId);
    const service = await tx.service.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: serviceId }, active: true },
    });
    const line = catalogLines({
      ...service,
      governmentFee: service.governmentFee.toString(),
      serviceFee: service.serviceFee.toString(),
      otherFee: service.otherFee.toString(),
      packageItems: service.packageItems as PackageItem[],
    }).find((l) => l.component === component);
    if (!line || line.category !== "service")
      throw Error("Only service charges can have branch overrides");
    const amount = amountSchema.parse(value(f, "amount", true));
    const where = {
      tenantId_branchId_serviceId_component: {
        tenantId,
        branchId,
        serviceId,
        component,
      },
    };
    const before = await tx.servicePrice.findUnique({ where });
    await tx.servicePrice.upsert({
      where,
      create: { tenantId, branchId, serviceId, component, amount },
      update: { amount },
    });
    await audit(
      tx,
      ctx.userId,
      tenantId,
      "pricing.change",
      JSON.stringify({
        serviceId,
        branchId,
        component,
        before: before?.amount.toString() ?? null,
        after: amount,
      }),
    );
    return { success: "Branch service charge saved." };
  }
  if (op === "workflow.save") {
    const serviceId = value(f, "serviceId", true);
    await tx.service.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: serviceId } },
    });
    const statuses = z
      .array(z.string().trim().min(1).max(60))
      .min(2)
      .max(20)
      .parse(
        String(f.get("statuses") ?? "")
          .split("\n")
          .filter(Boolean),
      );
    if (new Set(statuses).size !== statuses.length)
      throw Error("Use unique status names");
    // Existing applications retain their workflow snapshot, so history never changes.
    await tx.applicationWorkflow.upsert({
      where: { tenantId_serviceId: { tenantId, serviceId } },
      create: { tenantId, serviceId, statuses },
      update: { statuses },
    });
    return {
      success:
        "Workflow saved. Existing applications retain their original workflow.",
    };
  }
  if (op === "document.clone") {
    const source = await checkBill(tx, ctx, value(f, "id", true));
    if (!["quote", "invoice"].includes(source.kind))
      throw Error("Choose a quotation or invoice");
    permitted(
      ctx,
      source.kind === "invoice" ? "invoices.draft" : "quotes.create",
    );
    const supplyAt = z.coerce.date().parse(f.get("supplyAt") || new Date());
    const copy = await tx.bill.create({
      data: {
        tenantId,
        branchId: source.branchId,
        customerId: source.customerId,
        applicantRecordId: source.applicantRecordId,
        clonedFromId: source.id,
        pricePolicy: source.pricePolicy,
        createdBy: ctx.userId,
        kind: source.kind,
        lines: source.lines!,
        subtotal: source.subtotal,
        discount: source.discount,
        tax: source.tax,
        total: source.total,
        overallDiscount: source.overallDiscount,
        terms: source.terms,
        bankId: source.bankId,
        ...(source.bankDetails ? { bankDetails: source.bankDetails } : {}),
        supplyAt,
        dueAt: new Date(supplyAt.getTime() + 14 * 86400000),
      },
    });
    return {
      success: "Copied to a new draft. Review prices and dates before issuing.",
      link: `/t/${tenantId}/${source.kind === "quote" ? "quotations" : "invoices"}?id=${copy.id}&edit=1`,
    };
  }
  throw Error("Unknown blueprint action");
}
export async function createInvoiceApplications(
  tx: Tx,
  ctx: TenantContext,
  bill: {
    id: string;
    branchId: string;
    customerId: string;
    applicantRecordId: string | null;
    createdBy: string;
    lines: unknown;
  },
) {
  const tenantId = ctx.tenant.id;
  const seen = new Set<string>();
  for (const line of bill.lines as BillLine[]) {
    if (!line.serviceId) continue;
    const service = await tx.service.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: line.serviceId } },
    });
    const componentKey =
      service.kind === "package"
        ? `${service.id}:${line.component}`
        : service.id;
    if (seen.has(componentKey)) continue;
    seen.add(componentKey);
    const configured = await tx.applicationWorkflow.findUnique({
      where: { tenantId_serviceId: { tenantId, serviceId: service.id } },
    });
    const workflow = configured?.statuses ?? defaultWorkflow;
    const job = await tx.job.create({
      data: {
        tenantId,
        branchId: bill.branchId,
        customerId: bill.customerId,
        applicantRecordId: bill.applicantRecordId,
        billId: bill.id,
        serviceId: service.id,
        componentKey,
        checklist: json(
          service.checklist.map((name) => ({ name, done: false })),
        ),
        assigneeId: bill.createdBy,
        title: service.kind === "package" ? line.description : service.name,
        status: workflow[0],
        workflow: json(workflow),
      },
    });
    await tx.jobEvent.create({
      data: {
        tenantId,
        jobId: job.id,
        actorId: ctx.userId,
        status: workflow[0],
        note: "Created from issued invoice; assigned to invoice creator.",
      },
    });
  }
}
