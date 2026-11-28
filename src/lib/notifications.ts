import { z } from "zod";
import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { can } from "./permissions";
import {
  checkBranch,
  checkCustomer,
  checkBill,
  checkJob,
  permitted,
} from "./operation-access";
import { json, due } from "./ledger";
import { loadPrintDocument } from "./print-document";
import { workflowSettings } from "./workflow-settings";
import { today } from "./finance-ledger";
export async function queueNotification(
  tx: Tx,
  ctx: TenantContext,
  f: FormData,
) {
  const tenantId = ctx.tenant.id,
    branchId = String(f.get("branchId") ?? ""),
    customerId = String(f.get("customerId") ?? "");
  await checkBranch(tx, ctx, branchId);
  const customer = await checkCustomer(tx, ctx, customerId);
  const kind = z
    .enum(["custom", "quote", "invoice", "receipt", "application"])
    .parse(f.get("kind"));
  const entityId = String(f.get("entityId") ?? "") || null;
  const attachments: { kind: string; id: string }[] = [];
  if (kind !== "custom") {
    if (!entityId) throw Error("Select a related record");
    if (kind === "application") {
      permitted(ctx, "jobs.view");
      const job = await checkJob(tx, ctx, entityId);
      if (job.branchId !== branchId || job.customerId !== customerId)
        throw Error("Application must match customer and branch");
    } else {
      const record =
        kind === "receipt"
          ? await tx.receipt.findUniqueOrThrow({
              where: { tenantId_id: { tenantId, id: entityId } },
            })
          : await checkBill(tx, ctx, entityId);
      if (
        record.branchId !== branchId ||
        record.customerId !== customerId ||
        (kind !== "receipt" && "kind" in record && record.kind !== kind)
      )
        throw Error("Document must match type, customer and branch");
      await loadPrintDocument(
        tx,
        ctx,
        kind === "receipt" ? "receipt" : "bill",
        entityId,
      );
      attachments.push({
        kind: kind === "receipt" ? "receipt" : "bill",
        id: entityId,
      });
    }
  }
  const assetIds = z
    .array(z.string().min(1))
    .max(5)
    .parse(f.getAll("assetIds").map(String));
  if (assetIds.length) permitted(ctx, "documents.view");
  for (const id of assetIds) {
    const asset = await tx.asset.findFirstOrThrow({
      where: { tenantId, id, customerId },
    });
    if (asset.jobId) await checkJob(tx, ctx, asset.jobId);
    attachments.push({ kind: "asset", id });
  }
  const email = z.email().safeParse(customer.email);
  if (!email.success)
    throw Error(
      "Add a valid email address to this customer before sending a message.",
    );
  const recipient = email.data;
  const subject = z.string().trim().min(1).max(180).parse(f.get("subject"));
  const body = z.string().trim().min(1).max(5000).parse(f.get("body"));
  await tx.notification.create({
    data: {
      tenantId,
      branchId,
      customerId,
      actorId: ctx.userId,
      kind,
      entityId,
      recipient,
      subject,
      body,
      attachments: json(attachments),
      dedupeKey: String(f.get("requestKey")),
    },
  });
  return { success: "Email queued. Delivery status appears in Notifications." };
}
// Called by the worker under an explicitly selected active business owner's context.
export async function scheduleReminders(tx: Tx, ctx: TenantContext) {
  const config = workflowSettings(ctx.tenant.workflowSettings);
  if (!config.automaticEmail || !can(ctx.role, "notifications.send")) return;
  const tenantId = ctx.tenant.id,
    now = today(),
    day = 86400000;
  const bills = await tx.bill.findMany({
    where: {
      tenantId,
      status: { in: ["issued", "accepted"] },
      kind: { in: ["quote", "invoice"] },
      dueAt: { not: null },
    },
  });
  for (const bill of bills) {
    const diff = Math.round(
      (Date.parse(now) - Date.parse(bill.dueAt!.toISOString().slice(0, 10))) /
        day,
    );
    if (bill.kind === "quote" && diff > 0 && bill.status === "issued")
      await tx.bill.update({
        where: { id: bill.id },
        data: { status: "expired" },
      });
    if (
      bill.kind === "quote" &&
      (bill.status !== "issued" || !config.quoteReminders.includes(-diff))
    )
      continue;
    if (
      bill.kind === "invoice" &&
      (!config.invoiceReminders.includes(diff) ||
        (await due(tx, tenantId, bill.id)).lte(0))
    )
      continue;
    if (
      bill.kind === "quote" &&
      (await tx.bill.count({ where: { tenantId, sourceQuoteId: bill.id } }))
    )
      continue;
    const customer = await tx.customer.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: bill.customerId } },
    });
    if (!customer.active || !z.email().safeParse(customer.email).success)
      continue;
    const dedupeKey = `reminder:${bill.id}:${bill.dueAt!.toISOString()}:${diff}`;
    await tx.notification.upsert({
      where: { tenantId_dedupeKey: { tenantId, dedupeKey } },
      update: {},
      create: {
        tenantId,
        branchId: bill.branchId,
        customerId: bill.customerId,
        actorId: ctx.userId,
        kind: bill.kind,
        entityId: bill.id,
        recipient: customer.email,
        subject:
          bill.kind === "quote"
            ? `Quotation ${bill.number} expires soon`
            : `Payment reminder: ${bill.number}`,
        body:
          bill.kind === "quote"
            ? `Your quotation ${bill.number} is valid until ${bill.dueAt!.toISOString().slice(0, 10)}. Please contact us to proceed.`
            : `Please contact us regarding the outstanding balance on invoice ${bill.number}.`,
        dedupeKey,
        automatic: true,
      },
    });
  }
  const jobs = await tx.job.findMany({
    where: { tenantId, expiresAt: { not: null } },
  });
  const documents = await tx.customerDocument.findMany({
    where: { tenantId, expiresOn: { not: null } },
  });
  const home = await tx.branch.findFirst({
    where: { tenantId, active: true },
    orderBy: { createdAt: "asc" },
  });
  for (const record of [
    ...jobs.map((j) => ({
      id: j.id,
      customerId: j.customerId,
      branchId: j.branchId,
      kind: "application_expiry",
      expiry: j.expiresAt!.toISOString().slice(0, 10),
      label: j.title,
    })),
    ...documents.map((d) => ({
      id: d.id,
      customerId: d.customerId,
      branchId: home?.id,
      kind: "document_expiry",
      expiry: d.expiresOn!,
      label: d.kind,
    })),
  ]) {
    const days = Math.round(
      (Date.parse(record.expiry) - Date.parse(now)) / day,
    );
    if (!record.branchId || !config.expiryReminders.includes(days)) continue;
    const customer = await tx.customer.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: record.customerId } },
    });
    if (!customer.active || !z.email().safeParse(customer.email).success)
      continue;
    const dedupeKey = `expiry:${record.kind}:${record.id}:${record.expiry}:${days}`;
    await tx.notification.upsert({
      where: { tenantId_dedupeKey: { tenantId, dedupeKey } },
      update: {},
      create: {
        tenantId,
        branchId: record.branchId,
        customerId: record.customerId,
        actorId: ctx.userId,
        kind: record.kind,
        entityId: record.id,
        recipient: customer.email,
        subject: `${record.label}: ${days === 0 ? "expires today" : "expiry reminder"}`,
        body: `Your ${record.label} expires on ${record.expiry}. Please contact us regarding renewal.`,
        dedupeKey,
        automatic: true,
      },
    });
  }
}
export async function notificationStillValid(
  tx: Tx,
  ctx: TenantContext,
  n: {
    automatic: boolean;
    kind: string;
    entityId: string | null;
    customerId: string;
    recipient: string;
    dedupeKey: string;
  },
) {
  const customer = await checkCustomer(tx, ctx, n.customerId);
  if (!customer.active || customer.email !== n.recipient) return false;
  if (n.dedupeKey.startsWith("job-status:")) {
    if (!n.entityId) return false;
    await checkJob(tx, ctx, n.entityId);
    return true;
  }
  if (!n.automatic) return true;
  if (!workflowSettings(ctx.tenant.workflowSettings).automaticEmail)
    return false;
  if (!n.entityId) return false;
  if (n.dedupeKey.startsWith("event:")) {
    if (n.kind === "receipt") {
      permitted(ctx, "payments.view");
      return !!(await tx.receipt.findFirst({
        where: {
          tenantId: ctx.tenant.id,
          id: n.entityId,
          customerId: n.customerId,
        },
      }));
    }
    const record =
      n.kind === "application"
        ? await checkJob(tx, ctx, n.entityId)
        : await checkBill(tx, ctx, n.entityId);
    return n.dedupeKey.startsWith(
      `event:${n.kind}:${n.entityId}:${record.status}:`,
    );
  }

  if (n.kind === "application_expiry") {
    const job = await checkJob(tx, ctx, n.entityId);
    return (
      !!job.expiresAt &&
      n.dedupeKey.includes(`:${job.expiresAt.toISOString().slice(0, 10)}:`)
    );
  }
  if (n.kind === "document_expiry") {
    permitted(ctx, "documents.view");
    const d = await tx.customerDocument.findFirst({
      where: {
        tenantId: ctx.tenant.id,
        id: n.entityId,
        customerId: n.customerId,
      },
    });
    return !!d?.expiresOn && n.dedupeKey.includes(`:${d.expiresOn}:`);
  }
  const b = await checkBill(tx, ctx, n.entityId);
  if (!b.dueAt || !n.dedupeKey.includes(`:${b.dueAt.toISOString()}:`))
    return false;
  if (n.kind === "invoice")
    return b.status === "issued" && (await due(tx, ctx.tenant.id, b.id)).gt(0);
  return (
    b.status === "issued" &&
    !!b.dueAt &&
    b.dueAt > new Date() &&
    !(await tx.bill.count({
      where: { tenantId: ctx.tenant.id, sourceQuoteId: b.id },
    }))
  );
}
export async function queueAutomaticEvent(
  tx: Tx,
  ctx: TenantContext,
  kind: "quote" | "invoice" | "receipt" | "application",
  entityId: string,
  requestKey: string,
) {
  if (
    !workflowSettings(ctx.tenant.workflowSettings).automaticEmail ||
    !can(ctx.role, "notifications.send")
  )
    return;
  const tenantId = ctx.tenant.id;
  const record =
    kind === "application"
      ? await tx.job.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: entityId } },
        })
      : kind === "receipt"
        ? await tx.receipt.findUniqueOrThrow({
            where: { tenantId_id: { tenantId, id: entityId } },
          })
        : await tx.bill.findUniqueOrThrow({
            where: { tenantId_id: { tenantId, id: entityId } },
          });
  const customer = await checkCustomer(tx, ctx, record.customerId);
  if (!customer.active || !z.email().safeParse(customer.email).success) return;
  const label = "number" in record ? record.number : record.title;
  const status = "status" in record ? record.status : "received";
  const form = new FormData();
  for (const [key, value] of Object.entries({
    kind,
    entityId,
    customerId: record.customerId,
    branchId: record.branchId,
    requestKey: `event:${kind}:${entityId}:${status}:${requestKey}`,
    subject: `${label}: ${status}`,
    body: `Your ${kind} ${label} is ${status}. Please contact us if you need assistance.`,
  }))
    form.set(key, value);
  await queueNotification(tx, ctx, form);
  await tx.notification.update({
    where: {
      tenantId_dedupeKey: {
        tenantId,
        dedupeKey: String(form.get("requestKey")),
      },
    },
    data: { automatic: true },
  });
}

// Completion always records a notification, including actionable delivery failures.
export async function queueJobStatus(
  tx: Tx,
  ctx: TenantContext,
  job: {
    id: string;
    title: string;
    status: string;
    branchId: string;
    customerId: string;
  },
  requestKey: string,
  reason: string,
  send: boolean,
) {
  const { notificationRule, jobMessage } = await import("./job-workflow");
  const rule = notificationRule(job.status);
  if (rule === "internal" || (rule !== "mandatory" && !send)) return;
  if (rule !== "mandatory") permitted(ctx, "notifications.send");
  const customer = await checkCustomer(tx, ctx, job.customerId);
  const valid = z.email().safeParse(customer.email).success;
  const configured = !!process.env.SMTP_URL && !!process.env.MAIL_FROM;
  await tx.notification.create({
    data: {
      tenantId: ctx.tenant.id,
      branchId: job.branchId,
      customerId: job.customerId,
      actorId: ctx.userId,
      kind: "application",
      entityId: job.id,
      channel: "email",
      recipient: customer.email,
      subject: `${job.title}: ${job.status}`,
      body: jobMessage(job.title, job.status, reason),
      dedupeKey: `job-status:${job.id}:${requestKey}`,
      automatic: rule === "mandatory",
      status: valid && configured ? "queued" : "failed",
      error: !valid
        ? "Customer email is missing or invalid. Update the customer and retry."
        : !configured
          ? "Email delivery is not configured. Configure SMTP and retry."
          : "",
    },
  });
}
