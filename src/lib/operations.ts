import { createInvoiceJob } from "./invoice-job";
import { jobWorkflow, type JobItem } from "./job-workflow";
import { queueJobStatus } from "./notifications";
import { documentVatLines } from "./document-vat";
import { selfApplicant } from "./applicants";
import { queueAutomaticEvent } from "./notifications";
import { workflowSettings } from "./workflow-settings";
import { runPetty } from "./petty-cash";
import { blueprintPermissions, runBlueprint } from "./blueprint-operations";
import { Prisma } from "@prisma/client";
import { bankSchema } from "./bank-details";
import { catalogLines } from "./catalog-lines";
import { serviceLabel } from "./service-locations";
import {
  packageSchema,
  packageTotals,
  type PackageItem,
} from "./service-packages";
import { peoplePermissions, runPeople } from "./people-operations";
import {
  financePermissions,
  runFinance,
  requestApproval,
} from "./finance-operations";
import {
  openPeriod,
  dubaiDate,
  today,
  paymentAccount,
  postMoney,
} from "./finance-ledger";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { Tx } from "./db";
import { audit } from "./db";
import type { TenantContext } from "./auth";
import { can, type Permission } from "./permissions";
import {
  amountSchema,
  calculateLines,
  creditLines,
  decimal,
  type BillLine,
} from "./billing";
import {
  permitted,
  checkBranch,
  checkCustomer,
  checkBill,
  checkJob,
  transitions,
  jobStatuses,
} from "./operation-access";
import {
  nextNumber,
  snapshot,
  json,
  allocate,
  available,
  releaseOverpayment,
} from "./ledger";
import { digest } from "./crypto";
import { putObject, fileType } from "./storage";
export const operationPermissions: Record<string, Permission> = {
  "petty.configure": "settings.manage",
  "petty.expense": "pettycash.manage",
  "petty.submit": "pettycash.manage",
  "petty.pay": "pettycash.manage",
  "petty.upload": "pettycash.manage",
  "petty.open": "pettycash.manage",
  "petty.close": "pettycash.manage",
  ...blueprintPermissions,
  ...financePermissions,
  ...peoplePermissions,
  "customer.save": "customers.create",
  "customer.edit": "customers.edit",
  "bank.save": "settings.manage",
  "service.save": "services.manage",
  "service.category.save": "services.manage",
  "service.category.delete": "services.manage",
  "service.location.save": "services.manage",
  "package.save": "services.manage",
  "package.delete": "services.manage",
  "job.save": "jobs.manage",
  "job.update": "jobs.manage",
  "invoice.job": "jobs.manage",
  "asset.upload": "documents.upload",
  "quote.save": "quotes.create",
  "quote.issue": "quotes.create",
  "quote.status": "quotes.create",
  "quote.extend": "quotes.create",
  "quote.revise": "quotes.create",
  "quote.convert": "invoices.draft",
  "invoice.save": "invoices.draft",
  "invoice.issue": "invoices.issue",
  "invoice.credit": "refunds.request",
  "receipt.create": "payments.collect",
  "receipt.allocate": "payments.collect",
  "receipt.refund": "refunds.request",
  "receipt.reverse": "payments.reverse",
  "sequence.save": "settings.manage",
};
const val = (f: FormData, k: string, min = 0, max = 500) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .parse(f.get(k) ?? "");
const id = (f: FormData, k = "id") => val(f, k, 1, 100);
const money = (f: FormData, k: string) =>
  amountSchema.parse(String(f.get(k) ?? "0"));
const date = (f: FormData, k: string, required = false) => {
  const v = val(f, k);
  if (!v) {
    if (required) throw new Error(`${k} is required`);
    return null;
  }
  return z.coerce.date().parse(v);
};
const parsed = (f: FormData, k: string) => JSON.parse(String(f.get(k) ?? "[]"));
const billLink = (t: string, b: string, kind: string) =>
  `/t/${t}/${kind === "quote" ? "quotations" : "invoices"}?id=${b}`;
async function assignee(
  tx: Tx,
  ctx: TenantContext,
  branchId: string,
  userId: string,
) {
  const m = await tx.membership.findUniqueOrThrow({
    where: { tenantId_userId: { tenantId: ctx.tenant.id, userId } },
    include: { role: true },
  });
  if (
    !m.active ||
    (!m.role.owner && !m.branchIds.includes(branchId)) ||
    !can(m.role, "jobs.manage")
  )
    throw new Error("Choose an active job operator assigned to this branch");
  if (!can(ctx.role, "jobs.assign") && userId !== ctx.userId)
    throw new Error("You may only assign jobs to yourself");
}
async function createJob(
  tx: Tx,
  ctx: TenantContext,
  fields: {
    branchId: string;
    customerId: string;
    serviceId: string;
    assigneeId: string;
    billId?: string;
    applicantId?: string;
    title?: string;
    dueAt?: Date | null;
    notes?: string;
  },
) {
  await checkBranch(tx, ctx, fields.branchId);
  const customer = await checkCustomer(tx, ctx, fields.customerId);
  if (!customer.active) throw new Error("Customer is archived");
  const service = await tx.service.findUniqueOrThrow({
    where: {
      tenantId_id: { tenantId: ctx.tenant.id, id: fields.serviceId },
      active: true,
    },
  });
  await assignee(tx, ctx, fields.branchId, fields.assigneeId);
  if (fields.applicantId) {
    const applicant = await checkCustomer(tx, ctx, fields.applicantId);
    if (
      applicant.kind !== "individual" ||
      (applicant.id !== customer.id && applicant.companyId !== customer.id)
    )
      throw new Error(
        "Applicant must be this customer or linked to this company",
      );
  }
  const configured = await tx.applicationWorkflow.findUnique({
    where: {
      tenantId_serviceId: { tenantId: ctx.tenant.id, serviceId: service.id },
    },
  });
  const job = await tx.job.create({
    data: {
      ...fields,
      tenantId: ctx.tenant.id,
      title: fields.title || serviceLabel(service),
      status: "New Job",
      workflow: json([
        ...new Set([...jobWorkflow, ...(configured?.statuses ?? [])]),
      ]),
      items: json([
        {
          key: "1",
          name: service.name,
          serviceId: service.id,
          documents: service.checklist,
        },
      ]),
      checklist: json(
        [
          ...(service.kind === "package"
            ? (service.packageItems as PackageItem[]).map(
                (item, i) => `Step ${i + 1}: ${item.name}`,
              )
            : []),
          ...service.checklist,
        ].map((name) => ({ name, done: false })),
      ),
    },
  });
  await tx.jobEvent.create({
    data: {
      tenantId: ctx.tenant.id,
      jobId: job.id,
      actorId: ctx.userId,
      status: "New Job",
      note: "Job created",
    },
  });
  return job;
}
export async function runOperation(
  tx: Tx,
  ctx: TenantContext,
  op: string,
  f: FormData,
  file?: { bytes: Buffer; name: string },
  approved = false,
) {
  const permission = operationPermissions[op];
  if (!permission) throw new Error("Unknown operation");
  permitted(ctx, approved ? "refunds.approve" : permission);
  const tenantId = ctx.tenant.id;
  const key = z.uuid().parse(f.get("requestKey"));
  const fingerprint = digest(
    JSON.stringify(
      [...f.entries()]
        .filter(([k]) => k !== "requestKey")
        .map(([k, v]) => [
          k,
          typeof v === "string"
            ? v
            : file
              ? digest(file.bytes.toString("base64"))
              : "",
        ])
        .sort(),
    ),
  );
  const previous = await tx.operation.findUnique({
    where: { tenantId_key: { tenantId, key } },
  });
  if (previous) {
    if (
      previous.kind !== op ||
      previous.actorId !== ctx.userId ||
      previous.fingerprint !== fingerprint
    )
      throw new Error(
        "This request key was already used for a different operation",
      );
    return previous.result as {
      success: string;
      link?: string;
      applicantId?: string;
    };
  }
  let result: { success: string; link?: string; applicantId?: string } = {
    success: "Changes saved.",
  };
  let target = "";
  if (op.startsWith("petty.")) {
    result = await runPetty(tx, ctx, op, f, file);
  } else if (blueprintPermissions[op]) {
    result = await runBlueprint(tx, ctx, op, f);
  } else if (peoplePermissions[op]) {
    result = await runPeople(tx, ctx, op, f);
  } else if (financePermissions[op]) {
    result = await runFinance(tx, ctx, op, f, file, (kind, input) =>
      runOperation(tx, ctx, kind, input, undefined, true),
    );
  } else if (
    !approved &&
    (op === "invoice.credit" || op === "receipt.refund")
  ) {
    const record =
      op === "invoice.credit"
        ? await checkBill(tx, ctx, id(f))
        : await tx.receipt.findUniqueOrThrow({
            where: { tenantId_id: { tenantId, id: id(f) } },
          });
    await checkBranch(tx, ctx, record.branchId);
    const reason = val(f, "reason", 1, 1000);
    if (op === "invoice.credit") {
      const invoice = await checkBill(tx, ctx, record.id);
      if (invoice.kind !== "invoice" || invoice.status !== "issued")
        throw new Error("Choose an issued invoice");
      const quantities = z
        .record(z.string(), z.string().regex(/^\d{1,6}(\.\d{1,3})?$/))
        .parse(parsed(f, "quantities"));
      const credits = await tx.bill.findMany({
        where: { tenantId, parentId: invoice.id, kind: "credit" },
      });
      const totals = creditLines(
        invoice.lines as BillLine[],
        credits.flatMap((c) => c.lines as BillLine[]),
        quantities,
      );
      result = await requestApproval(tx, ctx, op, record.id, record.branchId, {
        reason,
        number: invoice.number,
        quantities: JSON.stringify(quantities),
        total: totals.total.toFixed(2),
      });
    } else {
      const amount = money(f, "amount");
      if (
        decimal(amount).lte(0) ||
        decimal(amount).gt(await available(tx, tenantId, record.id))
      )
        throw new Error("Refund exceeds available advance");
      result = await requestApproval(tx, ctx, op, record.id, record.branchId, {
        reason,
        amount,
        number: record.number,
      });
    }
  } else if (op === "customer.save" || op === "customer.edit") {
    const customerId = val(f, "id");
    if (customerId) {
      permitted(ctx, "customers.edit");
      await checkCustomer(tx, ctx, customerId);
    } else if (op === "customer.edit") throw new Error("Customer not found");
    const kind = z.enum(["individual", "company"]).parse(f.get("kind"));
    const companyId = val(f, "companyId") || null;
    if (companyId) {
      const parent = await checkCustomer(tx, ctx, companyId);
      if (
        parent.kind !== "company" ||
        kind !== "individual" ||
        companyId === customerId
      )
        throw new Error("Individuals can only link to a separate company");
    }
    const customerTrn = val(f, "taxNumber", 0, 30);
    if (customerTrn && !/^\d{15}$/.test(customerTrn))
      throw new Error("Customer TRN must contain 15 digits");
    const email = val(f, "email");
    if (email) z.email().parse(email);
    const contacts = z
      .array(
        z.object({
          name: z.string().min(1).max(100),
          phone: z.string().max(80),
          email: z.string().max(150),
        }),
      )
      .max(30)
      .parse(parsed(f, "contacts"));
    if (
      customerId &&
      kind === "individual" &&
      (await tx.customer.count({ where: { tenantId, companyId: customerId } }))
    )
      throw new Error(
        "A company with linked applicants cannot become an individual",
      );
    const phone = val(f, "phone", customerId ? 0 : 1, 80);
    const normalizedPhone = phone.replace(/\D/g, "").replace(/^00/, "");
    if (!customerId && !/^\d{7,15}$/.test(normalizedPhone))
      throw new Error("Enter a valid mobile number with country code");
    if (!customerId && normalizedPhone && f.get("confirmDuplicate") !== "on") {
      const duplicate = await tx.$queryRaw<
        { id: string; name: string }[]
      >`SELECT id,name FROM "Customer" WHERE "tenantId"=${tenantId} AND regexp_replace(regexp_replace(phone,'[^0-9]','','g'),'^00','')=${normalizedPhone} LIMIT 5`;
      if (duplicate.length)
        throw new Error(
          `Possible duplicate customer: ${duplicate.map((c) => c.name).join(", ")}. Review the existing profile, or confirm this is a different person.`,
        );
    }
    const fields = {
      kind,
      name: val(f, "name", 1, 150),
      arabicName: val(f, "arabicName", 0, 150),
      email,
      phone: val(f, "phone", customerId ? 0 : 1, 80),
      address: val(f, "address"),
      taxNumber: val(f, "taxNumber", 0, 30),
      companyId,
      contacts: json(contacts),
      notes: val(f, "notes", 0, 3000),
      active: f.get("active") !== "false",
    };
    // Identification is a sensitive field, independently protected from ordinary directory access.
    const sensitive = can(ctx.role, "documents.view")
      ? { identification: val(f, "identification", 0, 100) }
      : {};
    const beforeCustomer = customerId
      ? await checkCustomer(tx, ctx, customerId)
      : null;
    const customer = customerId
      ? await tx.customer.update({
          where: { tenantId_id: { tenantId, id: customerId } },
          data: { ...fields, ...sensitive },
        })
      : await tx.customer.create({
          data: { ...fields, ...sensitive, tenantId },
        });
    await audit(
      tx,
      ctx.userId,
      tenantId,
      "customer.details",
      JSON.stringify({
        id: customer.id,
        before: beforeCustomer
          ? {
              name: beforeCustomer.name,
              phone: beforeCustomer.phone,
              email: beforeCustomer.email,
              active: beforeCustomer.active,
            }
          : null,
        after: fields,
      }),
    );
    target = customer.id;
    result.link = `/t/${tenantId}/customers?id=${target}`;
  } else if (op === "bank.save") {
    const bankId = val(f, "id");
    const fields = bankSchema.parse(
      Object.fromEntries(
        ["bankName", "accountHolder", "accountNumber", "iban", "swift"].map(
          (key) => [key, String(f.get(key) ?? "")],
        ),
      ),
    );
    const active = f.get("active") !== "false",
      isDefault = active && f.get("isDefault") === "true";
    if (bankId)
      await tx.bankDetail.findUniqueOrThrow({
        where: { tenantId_id: { tenantId, id: bankId } },
      });
    if (isDefault)
      await tx.bankDetail.updateMany({
        where: { tenantId, isDefault: true },
        data: { isDefault: false },
      });
    const bank = bankId
      ? await tx.bankDetail.update({
          where: { tenantId_id: { tenantId, id: bankId } },
          data: { ...fields, active, isDefault },
        })
      : await tx.bankDetail.create({
          data: { tenantId, ...fields, active, isDefault },
        });
    target = bank.id;
  } else if (op === "service.location.save") {
    const locationId = val(f, "id");
    const name = val(f, "name", 1, 100);
    const duplicate = await tx.serviceLocation.findFirst({
      where: {
        tenantId,
        name: { equals: name, mode: "insensitive" },
        id: { not: locationId || undefined },
      },
    });
    if (duplicate) throw new Error("A location with this name already exists");
    const location = locationId
      ? await tx.serviceLocation.update({
          where: { tenantId_id: { tenantId, id: locationId } },
          data: { name },
        })
      : await tx.serviceLocation.create({ data: { tenantId, name } });
    if (locationId)
      await tx.service.updateMany({
        where: { tenantId, locationId },
        data: { location: name },
      });
    target = location.id;
    result.link = `/t/${tenantId}/service-locations`;
  } else if (op === "service.category.delete") {
    const categoryId = id(f);
    await tx.serviceCategory.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: categoryId } },
    });
    if (
      await tx.serviceCategory.count({
        where: { tenantId, parentId: categoryId },
      })
    )
      throw new Error("Move or delete this category’s subcategories first.");
    if (await tx.service.count({ where: { tenantId, categoryId } }))
      throw new Error(
        "Move the services assigned to this category before deleting it.",
      );
    await tx.serviceCategory.delete({
      where: { tenantId_id: { tenantId, id: categoryId } },
    });
    target = categoryId;
  } else if (op === "service.category.save") {
    const categoryId = val(f, "id");
    const parentId = val(f, "parentId") || null;
    const name = val(f, "name", 1, 100);
    if (categoryId)
      await tx.serviceCategory.findUniqueOrThrow({
        where: { tenantId_id: { tenantId, id: categoryId } },
      });
    let current = parentId;
    const seen = new Set<string>();
    while (current) {
      if (current === categoryId || seen.has(current))
        throw new Error(
          "A category cannot be placed inside itself or its descendants",
        );
      seen.add(current);
      const parent = await tx.serviceCategory.findUniqueOrThrow({
        where: { tenantId_id: { tenantId, id: current } },
      });
      current = parent.parentId;
    }
    const duplicate = await tx.serviceCategory.findFirst({
      where: { tenantId, parentId, name, id: { not: categoryId || undefined } },
    });
    if (duplicate)
      throw new Error("This category already exists under the selected parent");
    const category = categoryId
      ? await tx.serviceCategory.update({
          where: { tenantId_id: { tenantId, id: categoryId } },
          data: { name, parentId },
        })
      : await tx.serviceCategory.create({ data: { tenantId, name, parentId } });
    target = category.id;
    result.link = `/t/${tenantId}/service-categories`;
  } else if (op === "service.save") {
    const serviceId = val(f, "id");
    const kind = z.enum(["single", "package"]).parse(f.get("kind") || "single");
    const items =
      kind === "package" ? packageSchema.parse(parsed(f, "packageItems")) : [];
    const totals = items.length ? packageTotals(items) : null;
    const categoryId = val(f, "categoryId");
    let category = categoryId
      ? await tx.serviceCategory.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: categoryId } },
        })
      : null;
    if (!category) {
      const name = val(f, "category", 1, 100);
      category =
        (await tx.serviceCategory.findFirst({
          where: { tenantId, name, parentId: null },
        })) ?? (await tx.serviceCategory.create({ data: { tenantId, name } }));
    }
    const locationId = val(f, "locationId") || null;
    const location = locationId
      ? await tx.serviceLocation.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: locationId } },
        })
      : null;
    const fields = {
      kind,
      packageItems: json(items),
      locationId,
      location: location?.name ?? "",
      name: val(f, "name", 1, 150),
      arabicName: val(f, "arabicName", 0, 150),
      category: category.name,
      categoryId: category.id,
      governmentFee: totals
        ? totals.lines
            .filter((l) => l.category === "government")
            .reduce((sum, l) => sum.plus(l.subtotal), decimal(0))
            .toFixed(2)
        : money(f, "governmentFee"),
      serviceFee: totals
        ? totals.lines
            .filter((l) => l.category === "service")
            .reduce((sum, l) => sum.plus(l.subtotal), decimal(0))
            .toFixed(2)
        : money(f, "serviceFee"),
      otherFee: totals
        ? totals.lines
            .filter((l) => l.category === "other")
            .reduce((sum, l) => sum.plus(l.subtotal), decimal(0))
            .toFixed(2)
        : money(f, "otherFee"),
      governmentTax: z
        .enum(["standard", "zero", "exempt", "outside"])
        .parse(kind === "package" ? "outside" : f.get("governmentTax")),
      serviceTax: z
        .enum(["standard", "zero", "exempt", "outside"])
        .parse(kind === "package" ? "outside" : f.get("serviceTax")),
      otherTax: z
        .enum(["standard", "zero", "exempt", "outside"])
        .parse(kind === "package" ? "outside" : f.get("otherTax")),
      checklist: val(f, "checklist", 0, 2000)
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 30),
      active: f.get("active") !== "false",
    };
    const cost = totals
      ? { estimatedCost: totals.subtotal.toFixed(2) }
      : can(ctx.role, "costs.view")
        ? { estimatedCost: money(f, "estimatedCost") }
        : {};
    const previousService = serviceId
      ? await tx.service.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: serviceId } },
        })
      : null;
    const service = serviceId
      ? await tx.service.update({
          where: { tenantId_id: { tenantId, id: serviceId } },
          data: { ...fields, ...cost },
        })
      : await tx.service.create({
          data: { ...fields, estimatedCost: "0", ...cost, tenantId },
        });
    await audit(
      tx,
      ctx.userId,
      tenantId,
      "service.pricing",
      JSON.stringify({
        id: service.id,
        before: previousService,
        after: service,
      }),
    );
    if (previousService && previousService.kind === "package") {
      const oldItems = previousService.packageItems as PackageItem[],
        newItems = service.packageItems as PackageItem[];
      const removed = oldItems
        .map((item, i) => ({ item, i }))
        .filter(
          ({ item, i }) =>
            service.kind !== "package" ||
            !newItems[i] ||
            newItems[i].name !== item.name ||
            newItems[i].category !== item.category,
        )
        .map(({ i }) => String(i));
      if (removed.length)
        await tx.servicePrice.deleteMany({
          where: {
            tenantId,
            serviceId: service.id,
            component: { in: removed },
          },
        });
    }
    target = service.id;
    result.link = `/t/${tenantId}/services?id=${target}`;
  } else if (op === "package.save") {
    const packageId = val(f, "id");
    const name = val(f, "name", 1, 150);
    const arabicName = val(f, "arabicName", 0, 150);
    const price = money(f, "price");
    const active = f.get("active") !== "false";
    const rawServiceIds = parsed(f, "serviceIds") as string[];
    const serviceIds = z.array(z.string().min(1)).min(1).max(50).parse(rawServiceIds);
    // Verify all referenced services belong to this tenant
    const refCount = await tx.service.count({
      where: { tenantId, id: { in: serviceIds }, active: true },
    });
    if (refCount !== serviceIds.length)
      throw new Error("One or more selected services are not available");
    const pkg = packageId
      ? await tx.package.update({
          where: { tenantId_id: { tenantId, id: packageId } },
          data: { name, arabicName, price, active, serviceIds: json(serviceIds) },
        })
      : await tx.package.create({
          data: { tenantId, name, arabicName, price, active, serviceIds: json(serviceIds) },
        });
    target = pkg.id;
    result.link = `/t/${tenantId}/services?tab=packages`;
    result.success = packageId ? "Package saved." : "Package created.";
  } else if (op === "package.delete") {
    const packageId = id(f);
    await tx.package.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: packageId } },
    });
    await tx.package.delete({
      where: { tenantId_id: { tenantId, id: packageId } },
    });
    target = packageId;
    result.link = `/t/${tenantId}/services?tab=packages`;
    result.success = "Package deleted.";
  } else if (op === "invoice.job") {
    const job = await createInvoiceJob(
      tx,
      ctx,
      id(f),
      val(f, "assigneeId") || ctx.userId,
    );
    target = job.id;
    result.link = `/t/${tenantId}/jobs?id=${job.id}`;
  } else if (op === "job.save") {
    const job = await createJob(tx, ctx, {
      branchId: id(f, "branchId"),
      customerId: id(f, "customerId"),
      serviceId: id(f, "serviceId"),
      assigneeId: id(f, "assigneeId"),
      applicantId: val(f, "applicantId") || undefined,
      title: val(f, "title", 0, 200),
      dueAt: date(f, "dueAt"),
      notes: val(f, "notes", 0, 3000),
    });
    target = job.id;
    result.link = `/t/${tenantId}/jobs?id=${target}`;
  } else if (op === "job.update") {
    const job = await checkJob(tx, ctx, id(f));
    if (job.assigneeId !== ctx.userId) permitted(ctx, "jobs.assign");
    const status = z.string().parse(f.get("status"));
    if (
      ![
        ...jobWorkflow,
        ...jobStatuses,
        ...((job.workflow as string[]) ?? []),
        job.status,
      ].includes(status)
    )
      throw Error("Unknown job status");
    const reason = val(f, "eventNote", 1, 1000);
    if (
      [
        "On Hold",
        "Cancelled",
        "Application Rejected",
        "cancelled",
        "rejected",
      ].includes(status) &&
      !reason.trim()
    )
      throw Error("Provide a reason for this status");
    const userId = id(f, "assigneeId");
    if (userId !== job.assigneeId) {
      permitted(ctx, "jobs.assign");
      await assignee(tx, ctx, job.branchId, userId);
    }
    const original = z
      .array(z.object({ name: z.string(), done: z.boolean() }))
      .parse(job.checklist);
    const done = f.getAll("checklist").map(String);
    if (done.some((n) => !original.some((c) => c.name === n)))
      throw new Error("Unknown checklist item");
    if (
      ["ready", "Documents Received"].includes(status) &&
      original.some((c) => !done.includes(c.name))
    )
      throw new Error("Complete the document checklist before marking ready");
    await tx.job.update({
      where: { id: job.id },
      data: {
        status,
        applicantInfo: val(f, "applicantInfo", 0, 5000),
        assigneeId: userId,
        submittedAt: date(f, "submittedAt"),
        expiresAt: date(f, "expiresAt"),
        reference: val(f, "reference", 0, 150),
        dueAt: date(f, "dueAt"),
        notes: val(f, "notes", 0, 3000),
        checklist: json(
          original.map((c) => ({ ...c, done: done.includes(c.name) })),
        ),
      },
    });
    const assignmentNames =
      userId !== job.assigneeId
        ? await tx.membership.findMany({
            where: { tenantId, userId: { in: [userId, job.assigneeId] } },
            include: { user: { select: { name: true } } },
          })
        : [];
    await tx.jobEvent.create({
      data: {
        tenantId,
        jobId: job.id,
        actorId: ctx.userId,
        status,
        note:
          val(f, "eventNote", 1, 1000) +
          (userId !== job.assigneeId
            ? ` · Reassigned from ${assignmentNames.find((m) => m.userId === job.assigneeId)?.user.name ?? "Former employee"} to ${assignmentNames.find((m) => m.userId === userId)?.user.name ?? "Employee"}`
            : ""),
      },
    });
    if (status !== job.status)
      await queueJobStatus(
        tx,
        ctx,
        { ...job, status },
        key,
        reason,
        f.get("notify") === "on",
      );
    target = job.id;
  } else if (op === "asset.upload") {
    permitted(ctx, "documents.view");
    const customerId = id(f, "customerId");
    await checkCustomer(tx, ctx, customerId);
    const jobId = val(f, "jobId") || null;
    let applicantRecordId: string | null = null;
    const serviceKey = val(f, "serviceKey"),
      requirement = val(f, "requirement", 0, 250);
    if (jobId) {
      const job = await checkJob(tx, ctx, jobId);
      applicantRecordId = job.applicantRecordId;
      if (job.assigneeId !== ctx.userId) permitted(ctx, "jobs.assign");
      const item = (job.items as JobItem[]).find((i) => i.key === serviceKey);
      if (
        ((job.items as JobItem[]).length > 0 && !item) ||
        (requirement && !item?.documents.includes(requirement))
      )
        throw Error("Choose a valid service and document requirement");
      if (job.customerId !== customerId && job.applicantId !== customerId)
        throw new Error("Document customer does not match the job");
    }
    if (!file || file.bytes.length === 0 || file.bytes.length > 5 * 1024 * 1024)
      throw new Error("Choose a file up to 5 MB");
    const mime = fileType(file.bytes);
    const size = await tx.asset.aggregate({
      where: { tenantId },
      _sum: { size: true },
    });
    if (
      (size._sum.size ?? 0) +
        (ctx.tenant.logo?.length ?? 0) +
        file.bytes.length >
      ctx.tenant.plan.storageMb * 1024 * 1024
    )
      throw new Error("Storage quota exceeded");
    const storageKey = `${tenantId}/${key}/${digest(file.bytes.toString("base64"))}`;
    await putObject(storageKey, file.bytes, mime);
    const asset = await tx.asset.create({
      data: {
        tenantId,
        customerId,
        jobId,
        name: file.name.replace(/[\r\n/\\]/g, "_").slice(0, 150),
        mime,
        uploadedBy: ctx.userId,
        applicantRecordId,
        documentType: val(f, "documentType") || "other",
        serviceKey,
        requirement,
        size: file.bytes.length,
        storageKey,
        expiresAt: date(f, "expiresAt"),
      },
    });
    if (jobId) {
      const job = await checkJob(tx, ctx, jobId);
      const checklist = job.checklist as { name: string; done: boolean }[];
      await tx.job.update({
        where: { id: job.id },
        data: {
          checklist: json(
            checklist.map((c) => ({
              ...c,
              done:
                c.done ||
                (!!requirement &&
                  (c.name === `${serviceKey}: ${requirement}` ||
                    (!job.billId && c.name === requirement))),
            })),
          ),
        },
      });
      await tx.jobEvent.create({
        data: {
          tenantId,
          jobId,
          actorId: ctx.userId,
          status: job.status,
          note: `Document received: ${requirement || file.name}${serviceKey ? ` (service ${serviceKey})` : ""}`,
        },
      });
    }
    target = asset.id;
  } else if (op === "quote.save" || op === "invoice.save") {
    const kind = op === "quote.save" ? "quote" : "invoice";
    const billId = val(f, "id");
    const branchId = id(f, "branchId"),
      customerId = id(f, "customerId");
    await checkBranch(tx, ctx, branchId);
    const customer = await checkCustomer(tx, ctx, customerId);
    if (!customer.active) throw new Error("Customer is archived");
    if (billId) {
      const existing = await checkBill(tx, ctx, billId);
      if (!ctx.role.owner && existing.branchId !== branchId)
        throw new Error("An existing draft must stay in its original branch");
      if (existing.kind !== kind || existing.status !== "draft")
        throw new Error("Only drafts can be edited");
    }
    let applicantRecordId = val(f, "applicantRecordId") || null;
    if (applicantRecordId === "self")
      applicantRecordId = (await selfApplicant(tx, ctx, customerId)).id;
    if (applicantRecordId === "new") {
      permitted(ctx, "customers.edit");
      const name = val(f, "applicantName", 1, 150),
        relationship = val(f, "applicantRelationship") || "self";
      const existing = await tx.applicant.findFirst({
        where: { tenantId, customerId, name, relationship, active: true },
      });
      applicantRecordId =
        relationship === "self"
          ? (await selfApplicant(tx, ctx, customerId)).id
          : (
              existing ??
              (await tx.applicant.create({
                data: { tenantId, customerId, name, relationship },
              }))
            ).id;
    }
    if (!applicantRecordId)
      throw new Error("Select an applicant before saving this document");
    if (applicantRecordId)
      await tx.applicant.findFirstOrThrow({
        where: { id: applicantRecordId, tenantId, customerId, active: true },
      });
    const pricePolicy = billId
      ? (await checkBill(tx, ctx, billId)).pricePolicy
      : "service_only";
    const overallDiscount = money(f, "overallDiscount");
    const totals = calculateLines(
      await documentVatLines(tx, ctx, parsed(f, "lines")),
      overallDiscount,
      pricePolicy === "service_only",
    );
    if (totals.discount.gt(0)) permitted(ctx, "discounts.apply");
    for (const line of totals.lines) {
      if (line.serviceId)
        await tx.service.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: line.serviceId } },
        });
    }
    {
      for (const line of totals.lines) {
        if (!line.serviceId) {
          permitted(ctx, "pricing.override");
          if (line.category !== "service")
            throw new Error("Custom charges must be service charges");
          continue;
        }
        if (pricePolicy === "legacy" && can(ctx.role, "pricing.override"))
          continue;
        const service = await tx.service.findUniqueOrThrow({
          where: {
            tenantId_id: { tenantId, id: line.serviceId },
            active: true,
          },
        });
        const expected = catalogLines({
          ...service,
          governmentFee: service.governmentFee.toFixed(2),
          serviceFee: service.serviceFee.toFixed(2),
          otherFee: service.otherFee.toFixed(2),
          packageItems: service.packageItems as PackageItem[],
        }).find((l) => l.component === line.component);
        const override = await tx.servicePrice.findUnique({
          where: {
            tenantId_branchId_serviceId_component: {
              tenantId,
              branchId,
              serviceId: service.id,
              component: line.component ?? "",
            },
          },
        });
        if (expected && override && expected.category === "service")
          expected.unitPrice = override.amount.toFixed(2);
        const mayAdjust =
          can(ctx.role, "pricing.override") && expected?.category === "service";
        if (
          !expected ||
          (!mayAdjust && !decimal(expected.unitPrice).eq(line.unitPrice)) ||
          (ctx.tenant.vatEnabled &&
            expected.taxTreatment !== line.taxTreatment) ||
          expected.category !== line.category ||
          line.taxInclusive !== true
        )
          throw new Error(
            "Changing catalog prices or VAT requires price override permission",
          );
      }
    }
    const supplyAt = date(f, "supplyAt", true)!,
      dueAt = date(f, "dueAt", true)!;
    if (dueAt < supplyAt)
      throw new Error("Due/validity date must be on or after the supply date");
    const fields = {
      branchId,
      customerId,
      kind,
      overallDiscount,
      pricePolicy,
      applicantRecordId,
      bankId: null,
      bankDetails: Prisma.DbNull,
      vatEnabled: ctx.tenant.vatEnabled,
      vatRevision: ctx.tenant.vatRevision,
      lines: json(totals.lines),
      subtotal: totals.subtotal,
      discount: totals.discount,
      tax: totals.tax,
      total: totals.total,
      terms: val(f, "terms", 0, 3000),
      supplyAt,
      dueAt,
    };
    const bill = billId
      ? await tx.bill.update({ where: { id: billId }, data: fields })
      : await tx.bill.create({
          data: { ...fields, tenantId, createdBy: ctx.userId },
        });
    target = bill.id;
    result.link = billLink(tenantId, bill.id, kind);
    result.success = "Draft saved. Review and issue when ready.";
  } else if (op === "quote.issue" || op === "invoice.issue") {
    const bill = await checkBill(tx, ctx, id(f));
    if (
      bill.kind !== (op === "quote.issue" ? "quote" : "invoice") ||
      bill.status !== "draft"
    )
      throw new Error("Only a matching draft can be issued");
    if (
      bill.vatEnabled !== ctx.tenant.vatEnabled ||
      bill.vatRevision !== ctx.tenant.vatRevision
    )
      throw new Error(
        "Company VAT settings changed. Edit, review and save this draft before issuing.",
      );
    if (bill.total.lte(0))
      throw new Error("Document total must be greater than zero");
    if (bill.kind === "quote" && (!bill.dueAt || bill.dueAt < new Date()))
      throw new Error("Quotation validity must be in the future");
    if (
      (bill.lines as BillLine[]).some((l) => l.taxTreatment === "standard") &&
      !/^\d{15}$/.test(ctx.tenant.taxNumber)
    )
      throw new Error(
        "Set your 15-digit business TRN before issuing taxable documents",
      );
    if (ctx.tenant.vatEnabled && !/^\d{15}$/.test(ctx.tenant.taxNumber))
      throw new Error("Your business TRN must contain 15 digits");
    if (bill.kind === "invoice" && !bill.applicantRecordId)
      throw new Error(
        "Select an applicant in Edit draft before issuing this invoice",
      );
    const applicant = bill.applicantRecordId
      ? await tx.applicant.findFirstOrThrow({
          where: {
            id: bill.applicantRecordId,
            tenantId,
            customerId: bill.customerId,
            active: true,
          },
        })
      : null;
    const snap = {
      ...(applicant
        ? {
            applicant: {
              name: applicant.name,
              relationship: applicant.relationship,
            },
          }
        : {}),
      ...(await snapshot(tx, ctx, bill.branchId, bill.customerId)),
      vatEnabled: bill.vatEnabled,
    };
    if (!snap.seller.address)
      throw new Error("Add your business address before issuing documents");
    if (!snap.customer.address)
      throw new Error("Add the customer address before issuing documents");
    await openPeriod(tx, ctx, bill.branchId, dubaiDate(bill.supplyAt));
    const number = await nextNumber(tx, ctx, bill.branchId, bill.kind);
    await tx.bill.update({
      where: { id: bill.id },
      data: {
        status: "issued",
        number,
        issuedAt: new Date(),
        snapshot: json(snap),
      },
    });

    target = bill.id;
    result.success = `${number} issued. Its details are now locked.`;
    if (op === "invoice.issue" && f.get("receivePayment") === "true") {
      permitted(ctx, "payments.collect");
      const entries = f.get("paymentEntries")
        ? z
            .array(
              z.object({
                method: z.enum(["cash", "bank", "card"]),
                amount: z.string(),
                accountId: z.string(),
                reference: z.string().max(150),
              }),
            )
            .min(1)
            .max(10)
            .parse(parsed(f, "paymentEntries"))
        : [
            {
              method: val(f, "method"),
              amount: bill.total.toFixed(2),
              accountId: val(f, "accountId"),
              reference: val(f, "paymentReference"),
            },
          ];
      const normalized = entries.map((e) => ({
        ...e,
        amount: amountSchema.parse(
          e.amount || (entries.length === 1 ? bill.total.toFixed(2) : ""),
        ),
      }));
      const collected = normalized.reduce(
        (n, e) => n.plus(e.amount),
        decimal(0),
      );
      if (collected.gt(bill.total))
        throw new Error("Payments exceed the invoice total");
      for (const [i, entry] of normalized.entries()) {
        const receiptForm = new FormData();
        const receiptFields = {
          requestKey: randomUUID(),
          branchId: bill.branchId,
          customerId: bill.customerId,
          amount: entry.amount,
          method: entry.method,
          accountId: entry.accountId,
          reference: entry.reference || `INVOICE-${bill.id}-${i + 1}`,
          paidAt: new Date().toISOString(),
          allocations: JSON.stringify([
            { invoiceId: bill.id, amount: entry.amount },
          ]),
        };
        for (const [key, value] of Object.entries(receiptFields))
          receiptForm.set(key, value);
        await runOperation(tx, ctx, "receipt.create", receiptForm);
      }
      result.success = `${number} issued. ${normalized.length} payment receipt(s) recorded.`;
    }
  } else if (op === "quote.status") {
    const bill = await checkBill(tx, ctx, id(f));
    const status = z
      .enum(["accepted", "rejected", "cancelled", "expired"])
      .parse(f.get("status"));
    if (
      bill.kind !== "quote" ||
      !["draft", "issued", "accepted"].includes(bill.status)
    )
      throw new Error("Quotation status cannot be changed");
    if (await tx.bill.count({ where: { tenantId, sourceQuoteId: bill.id } }))
      throw new Error("Converted quotations cannot be changed");
    if (status !== "cancelled" && bill.status !== "issued")
      throw new Error("Issue the quotation first");
    if (
      ["accepted", "rejected"].includes(status) &&
      bill.dueAt &&
      bill.dueAt < new Date()
    )
      throw new Error("This quotation has expired");
    if (status === "expired" && (!bill.dueAt || bill.dueAt > new Date()))
      throw new Error("Quotation is still valid");
    if (bill.status === "draft" && status === "cancelled") {
      await tx.bill.delete({ where: { id: bill.id } });
      result.link = `/t/${tenantId}/quotations`;
    } else await tx.bill.update({ where: { id: bill.id }, data: { status } });
    target = bill.id;
  } else if (op === "quote.revise" || op === "quote.extend") {
    const old = await checkBill(tx, ctx, id(f));
    if (
      old.kind !== "quote" ||
      old.status === "draft" ||
      old.status === "superseded"
    )
      throw new Error("Choose an issued quotation");
    if (await tx.bill.count({ where: { tenantId, sourceQuoteId: old.id } }))
      throw new Error("A converted quotation cannot be revised");
    const extendedDue =
      op === "quote.extend"
        ? date(f, "dueAt", true)!
        : new Date(
            Date.now() +
              workflowSettings(ctx.tenant.workflowSettings).quoteDays *
                86400000,
          );
    if (
      op === "quote.extend" &&
      (extendedDue <= new Date() || (old.dueAt && extendedDue <= old.dueAt))
    )
      throw new Error("Choose a later future validity date");
    if (op === "quote.extend") val(f, "reason", 1, 1000);
    await tx.bill.update({
      where: { id: old.id },
      data: { status: "superseded" },
    });
    const bill = await tx.bill.create({
      data: {
        tenantId,
        createdBy: ctx.userId,
        branchId: old.branchId,
        customerId: old.customerId,
        applicantRecordId: old.applicantRecordId,
        kind: "quote",
        parentId: old.id,
        version: old.version + 1,
        pricePolicy: old.pricePolicy,
        overallDiscount: old.overallDiscount,
        bankId: null,
        bankDetails: Prisma.DbNull,
        vatEnabled: old.vatEnabled,
        vatRevision: old.vatRevision,
        lines: json(old.lines),
        subtotal: old.subtotal,
        discount: old.discount,
        tax: old.tax,
        total: old.total,
        terms: old.terms,
        supplyAt: new Date(),
        dueAt: extendedDue,
      },
    });
    target = bill.id;
    result.link = billLink(tenantId, bill.id, "quote");
    if (op === "quote.extend") {
      const issue = new FormData();
      issue.set("id", bill.id);
      issue.set("requestKey", randomUUID());
      await runOperation(tx, ctx, "quote.issue", issue);
      result.success =
        "Quotation extended as a new version. The previous PDF remains in history.";
    }
  } else if (op === "quote.convert") {
    const quote = await checkBill(tx, ctx, id(f));
    if (quote.kind !== "quote" || quote.status !== "accepted")
      throw new Error("Only accepted quotations can be converted");
    const existing = await tx.bill.findUnique({
      where: { tenantId_sourceQuoteId: { tenantId, sourceQuoteId: quote.id } },
    });
    if (existing) {
      target = existing.id;
      result = {
        success: "This quotation has already been converted.",
        link: billLink(tenantId, existing.id, "invoice"),
      };
    } else {
      const invoice = await tx.bill.create({
        data: {
          tenantId,
          createdBy: ctx.userId,
          branchId: quote.branchId,
          customerId: quote.customerId,
          applicantRecordId: quote.applicantRecordId,
          kind: "invoice",
          sourceQuoteId: quote.id,
          pricePolicy: quote.pricePolicy,
          overallDiscount: quote.overallDiscount,
          bankId: null,
          bankDetails: Prisma.DbNull,
          vatEnabled: quote.vatEnabled,
          vatRevision: quote.vatRevision,
          lines: json(quote.lines),
          subtotal: quote.subtotal,
          discount: quote.discount,
          tax: quote.tax,
          total: quote.total,
          terms: quote.terms,
          supplyAt: new Date(),
          dueAt: new Date(
            Date.now() +
              workflowSettings(ctx.tenant.workflowSettings).invoiceDays *
                86400000,
          ),
        },
      });
      target = invoice.id;
      result = {
        success: "Quotation converted into an invoice draft.",
        link: billLink(tenantId, invoice.id, "invoice"),
      };
    }
  } else if (op === "invoice.credit") {
    const invoice = await checkBill(tx, ctx, id(f));
    if (invoice.kind !== "invoice" || invoice.status !== "issued")
      throw new Error("Choose an issued invoice");
    await openPeriod(tx, ctx, invoice.branchId, today());
    const earlier = await tx.bill.findMany({
      where: { tenantId, parentId: invoice.id, kind: "credit" },
    });
    const quantities = z
      .record(z.string(), z.string().regex(/^\d{1,6}(\.\d{1,3})?$/))
      .parse(parsed(f, "quantities"));
    const totals = creditLines(
      invoice.lines as BillLine[],
      earlier.flatMap((b) => b.lines as BillLine[]),
      quantities,
    );
    const number = await nextNumber(tx, ctx, invoice.branchId, "credit");
    const credit = await tx.bill.create({
      data: {
        tenantId,
        createdBy: ctx.userId,
        branchId: invoice.branchId,
        customerId: invoice.customerId,
        kind: "credit",
        status: "issued",
        parentId: invoice.id,
        number,
        lines: json(totals.lines),
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        snapshot: json(invoice.snapshot),
        terms: invoice.terms,
        reason: val(f, "reason", 1, 1000),
        supplyAt: invoice.supplyAt,
        issuedAt: new Date(),
      },
    });
    await releaseOverpayment(tx, ctx, invoice.id);
    target = credit.id;
    result = {
      success: `${number} issued. Excess allocations are now available as customer advances.`,
      link: billLink(tenantId, credit.id, "credit"),
    };
  } else if (op === "receipt.create") {
    const branchId = id(f, "branchId"),
      customerId = id(f, "customerId");
    await checkBranch(tx, ctx, branchId);
    await checkCustomer(tx, ctx, customerId);
    const amount = money(f, "amount");
    if (decimal(amount).lte(0)) throw new Error("Payment must be positive");
    const method = z.enum(["cash", "bank", "card"]).parse(f.get("method"));
    const reference = val(f, "reference", 1, 150);
    const paidAt = date(f, "paidAt", true)!;
    if (paidAt > new Date(Date.now() + 86400000))
      throw new Error("Payment date cannot be in the future");
    const allocations = z
      .array(z.object({ invoiceId: z.string(), amount: amountSchema }))
      .max(100)
      .parse(parsed(f, "allocations"))
      .filter((a) => decimal(a.amount).gt(0));
    const selectedAccount = await paymentAccount(
      tx,
      ctx,
      branchId,
      method,
      val(f, "accountId"),
    );
    const number = await nextNumber(tx, ctx, branchId, "receipt");
    const receipt = await tx.receipt.create({
      data: {
        tenantId,
        branchId,
        customerId,
        amount,
        method,
        reference,
        number,
        paidAt,
        snapshot: json({
          ...(await snapshot(tx, ctx, branchId, customerId)),
          allocations: await Promise.all(
            allocations.map(async (a) => ({
              ...a,
              number: (
                await tx.bill.findUniqueOrThrow({
                  where: { tenantId_id: { tenantId, id: a.invoiceId } },
                })
              ).number,
            })),
          ),
          amount,
          method,
          reference,
        }),
      },
    });
    await postMoney(tx, ctx, {
      accountId: selectedAccount.id,
      amount,
      date: dubaiDate(paidAt),
      sourceType: "receipt",
      sourceId: receipt.id,
      reason: `Receipt ${number}`,
    });
    await allocate(tx, ctx, receipt.id, allocations);
    target = receipt.id;
    result = {
      success: `${number} recorded. Unallocated funds remain as a customer advance.`,
      link: `/t/${tenantId}/payments?id=${receipt.id}`,
    };
  } else if (op === "receipt.allocate") {
    const allocations = z
      .array(z.object({ invoiceId: z.string(), amount: amountSchema }))
      .max(100)
      .parse(parsed(f, "allocations"))
      .filter((a) => decimal(a.amount).gt(0));
    if (!allocations.length) throw new Error("Enter an allocation amount");
    await allocate(tx, ctx, id(f), allocations);
    target = id(f);
  } else if (op === "receipt.refund" || op === "receipt.reverse") {
    const receipt = await tx.receipt.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: id(f) } },
    });
    await checkBranch(tx, ctx, receipt.branchId);
    const reason = val(f, "reason", 1, 1000);
    const kind = op === "receipt.refund" ? "refund" : "reversal";
    let amount = decimal(money(f, "amount"));
    if (kind === "reversal") {
      if (
        await tx.paymentAdjustment.count({
          where: { tenantId, receiptId: receipt.id },
        })
      )
        throw new Error("A refunded or reversed receipt cannot be reversed");
      const allocations = await tx.allocation.groupBy({
        by: ["invoiceId"],
        where: { tenantId, receiptId: receipt.id },
        _sum: { amount: true },
      });
      for (const a of allocations) {
        if (decimal(a._sum.amount ?? 0).gt(0))
          await tx.allocation.create({
            data: {
              tenantId,
              receiptId: receipt.id,
              invoiceId: a.invoiceId,
              amount: decimal(a._sum.amount!).negated(),
              reason: "Payment reversal",
            },
          });
      }
      amount = decimal(receipt.amount);
    }
    if (
      amount.lte(0) ||
      amount.gt(
        await available(
          tx,
          tenantId,
          receipt.id,
          approved ? val(f, "approvalId") : undefined,
        ),
      )
    )
      throw new Error("Refund exceeds the available customer advance");
    const number = await nextNumber(tx, ctx, receipt.branchId, kind);
    const adjustment = await tx.paymentAdjustment.create({
      data: {
        tenantId,
        receiptId: receipt.id,
        kind,
        amount,
        reason,
        number,
        snapshot: json({
          ...(await snapshot(tx, ctx, receipt.branchId, receipt.customerId)),
          originalReceipt: receipt.number,
          amount: amount.toFixed(2),
          reason,
          method: receipt.method,
        }),
      },
    });
    const originalEntry = await tx.moneyEntry.findFirstOrThrow({
      where: { tenantId, sourceType: "receipt", sourceId: receipt.id },
    });
    await postMoney(tx, ctx, {
      accountId: originalEntry.accountId,
      amount: amount.negated().toFixed(2),
      date: today(),
      sourceType: "adjustment",
      sourceId: adjustment.id,
      reason,
    });
    target = adjustment.id;
    result.success = `${number} recorded. The original receipt remains in the history.`;
  } else if (op === "sequence.save") {
    const branchId = id(f, "branchId");
    await checkBranch(tx, ctx, branchId);
    const kind = z
      .enum(["quote", "invoice", "credit", "receipt", "refund", "reversal"])
      .parse(f.get("kind"));
    const existing = await tx.documentSequence.findUnique({
      where: { tenantId_branchId_kind: { tenantId, branchId, kind } },
    });
    if (existing?.used)
      throw new Error("Numbering cannot change after first issuance");
    const prefix = z
      .string()
      .regex(/^[A-Z0-9-]{2,30}$/)
      .parse(f.get("prefix"));
    const nextValue = z.coerce
      .number()
      .int()
      .min(1)
      .max(999999999)
      .parse(f.get("nextValue"));
    await tx.documentSequence.upsert({
      where: { tenantId_branchId_kind: { tenantId, branchId, kind } },
      create: { tenantId, branchId, kind, prefix, nextValue },
      update: { prefix, nextValue },
    });
    target = branchId;
  }
  if (["quote.issue", "invoice.issue", "receipt.create"].includes(op) && target)
    await queueAutomaticEvent(
      tx,
      ctx,
      op === "job.update"
        ? "application"
        : op === "receipt.create"
          ? "receipt"
          : op === "quote.issue"
            ? "quote"
            : "invoice",
      target,
      key,
    );
  target ||= val(f, "id") || ("target" in result ? String(result.target) : "");
  await audit(
    tx,
    ctx.userId,
    tenantId,
    op,
    JSON.stringify({
      target,
      branchId: val(f, "branchId"),
      reason: val(f, "reason", 0, 1000),
    }),
  );
  await tx.operation.create({
    data: {
      tenantId,
      key,
      actorId: ctx.userId,
      kind: op,
      fingerprint,
      result: json(result),
    },
  });
  return result;
}
