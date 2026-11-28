import { documentHtml } from "../src/lib/pdf";
import { loadPrintDocument } from "../src/lib/print-document";
import { saveApplicant, selfApplicant } from "../src/lib/applicants";
import { catalogLines } from "../src/lib/catalog-lines";
import { serviceLabel } from "../src/lib/service-locations";
import { packageLines, packageTotals } from "../src/lib/service-packages";
import { cleanupFinance } from "./finance-cleanup";
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { db, scoped } from "../src/lib/db";
import { runOperation } from "../src/lib/operations";
import {
  displayBillLines,
  calculateLines,
  creditLines,
  decimal,
  type BillLine,
} from "../src/lib/billing";
import { due, available } from "../src/lib/ledger";
import { checkJob } from "../src/lib/operation-access";
import { hashPassword } from "../src/lib/crypto";
import { presets } from "../src/lib/permissions";
import type { TenantContext } from "../src/lib/auth";
const root = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DIRECT_DATABASE_URL }),
});
function form(fields: Record<string, unknown>, key = randomUUID()) {
  if (fields.customerId && fields.lines)
    fields = {
      applicantRecordId: "new",
      applicantName: "Test applicant",
      applicantRelationship: "self",
      ...fields,
    };
  const f = new FormData();
  f.set("requestKey", key);
  for (const [k, v] of Object.entries(fields))
    if (v !== undefined)
      f.set(k, typeof v === "string" ? v : JSON.stringify(v));
  return f;
}
const line = (price = "100", quantity = "1") => ({
  id: randomUUID(),
  description: "Typing service",
  arabicDescription: "خدمة الطباعة",
  category: "service",
  quantity,
  unitPrice: price,
  discount: "0",
  taxTreatment: "standard",
});
test("decimal line math, validation and residual credit rounding", () => {
  const result = calculateLines([line("0.10", "3")]);
  assert.equal(result.subtotal.toFixed(2), "0.30");
  assert.equal(result.tax.toFixed(2), "0.02");
  assert.equal(result.total.toFixed(2), "0.32");
  assert.throws(() => calculateLines([{ ...line(), discount: "101" }]));
  const original = calculateLines([line("0.10", "3")]).lines;
  const a = creditLines(original, [], { [original[0].id]: "1" });
  const b = creditLines(original, a.lines, { [original[0].id]: "2" });
  assert.equal(a.tax.plus(b.tax).toFixed(2), "0.02");
  assert.equal(a.total.plus(b.total).toFixed(2), "0.32");
  assert.throws(() =>
    creditLines(original, [...a.lines, ...b.lines], { [original[0].id]: "1" }),
  );
});
test("inclusive VAT, overall discount allocation and partial credits reconcile", () => {
  const r = calculateLines(
    [
      { ...line("105"), taxInclusive: true },
      { ...line("100"), taxInclusive: true, taxTreatment: "zero" },
    ],
    "20.50",
  );
  assert.equal(r.total.toFixed(2), "184.50");
  assert.equal(displayBillLines(r.lines)[0].total, "105.00");
  const legacyDiscount = calculateLines([line("100")], "5");
  assert.equal(legacyDiscount.total.toFixed(2), "100.00");
  assert.equal(displayBillLines(legacyDiscount.lines)[0].total, "105.00");
  assert.equal(r.tax.toFixed(2), "4.50");
  assert.equal(r.lines[0].documentDiscount, "10.50");
  assert.equal(r.lines[1].documentDiscount, "10.00");
  const cents = calculateLines(
    [0, 1, 2].map(() => ({ ...line("0.01"), taxInclusive: true })),
    "0.02",
  );
  assert.equal(cents.total.toFixed(2), "0.01");
  assert.equal(cents.discount.toFixed(2), "0.02");
  const original = calculateLines(
    [{ ...line("105", "3"), taxInclusive: true, discount: "5" }],
    "10",
  ).lines;
  const a = creditLines(original, [], { [original[0].id]: "1" });
  const b = creditLines(original, a.lines, { [original[0].id]: "2" });
  assert.equal(a.total.plus(b.total).toFixed(2), "300.00");
  assert.equal(a.tax.plus(b.tax).toFixed(2), original[0].tax);
  const reopened = calculateLines(
    original.map((l) => ({ ...l, discount: l.itemDiscount! })),
    "10",
  );
  assert.equal(reopened.total.toFixed(2), "300.00");
  assert.throws(() =>
    calculateLines([{ ...line("10"), taxInclusive: true }], "10.01"),
  );
});
test("operations: lifecycle, isolation, immutable documents and concurrent money handling", async (t) => {
  const suffix = randomUUID();
  let tenantId = "",
    planId = "",
    userId = "";
  let ctx: TenantContext,
    otherBranch = "",
    customerId = "",
    serviceId = "",
    quoteId = "",
    invoiceId = "";
  const exec = (op: string, f: FormData, context = ctx) =>
    scoped(context.userId, tenantId, false, (tx) =>
      // These tests exercise posting after approval; finance.test.ts tests the approval gate.
      runOperation(
        tx,
        context,
        op,
        f,
        undefined,
        ["invoice.credit", "receipt.refund"].includes(op),
      ),
    );
  const getId = (link?: string) =>
    new URL(link!, "http://example.test").searchParams.get("id")!;
  try {
    const plan = await root.plan.create({
      data: {
        name: `ops-test-${suffix}`,
        monthlyPrice: 10,
        maxBranches: 5,
        maxUsers: 5,
        storageMb: 10,
      },
    });
    planId = plan.id;
    const tenant = await root.tenant.create({
      data: {
        name: "Operations Test",
        arabicName: "مركز اختبار",
        slug: `ops-${suffix}`,
        planId,
        renewsAt: new Date(Date.now() + 86400000),
        address: "Dubai, UAE",
        taxNumber: "100000000000003",
        vatEnabled: true,
      },
      include: { plan: true },
    });
    tenantId = tenant.id;
    const branch = await root.branch.create({
      data: { tenantId, name: "Main", code: "MAIN" },
    });
    otherBranch = (
      await root.branch.create({
        data: { tenantId, name: "Other", code: "OTHER" },
      })
    ).id;
    const user = await root.user.create({
      data: {
        name: "Operator",
        email: `${suffix}@example.test`,
        password: hashPassword(randomUUID()),
      },
    });
    userId = user.id;
    const role = await root.role.create({
      data: {
        tenantId,
        name: "Owner",
        owner: true,
        permissions: presets.Owner,
      },
    });
    const member = await root.membership.create({
      data: { tenantId, userId, roleId: role.id, branchIds: [branch.id] },
    });
    ctx = { tenant, role, member: { ...member, role }, userId };
    await t.test(
      "customer and service records, and tenant-only operational RLS",
      async () => {
        customerId = getId(
          (
            await exec(
              "customer.save",
              form({
                name: "Client",
                phone: "0501234567",
                kind: "individual",
                address: "Abu Dhabi",
                contacts: [],
                active: "true",
              }),
            )
          ).link,
        );
        serviceId = getId(
          (
            await exec(
              "service.save",
              form({
                name: "Visa application",
                category: "Visa",
                governmentFee: "200",
                serviceFee: "100",
                otherFee: "0",
                governmentTax: "outside",
                serviceTax: "standard",
                otherTax: "outside",
                estimatedCost: "10",
                checklist: "Passport",
                active: "true",
              }),
            )
          ).link,
        );
        assert.equal(await db.customer.count(), 0);
        assert.equal(
          await scoped(userId, "", true, (tx) => tx.customer.count()),
          0,
          "platform cannot read operational data",
        );
      },
    );

    await t.test(
      "bank snapshots, discount permissions and catalog price protection",
      async () => {
        await exec(
          "bank.save",
          form({
            bankName: "Test Bank",
            accountHolder: "Test Center",
            accountNumber: "12345",
            iban: "",
            swift: "",
            isDefault: "true",
          }),
        );
        const bank = await root.bankDetail.findFirstOrThrow({
          where: { tenantId },
        });
        assert.equal(await db.bankDetail.count(), 0);
        const service = await root.service.findUniqueOrThrow({
          where: { id: serviceId },
        });
        const lines = catalogLines({
          ...service,
          governmentFee: "200",
          serviceFee: "100",
          otherFee: "0",
          packageItems: [],
        });
        const restricted = {
          ...ctx,
          role: { ...ctx.role, owner: false, permissions: ["quotes.create"] },
        };
        const fields = {
          dueAt: "2026-12-11",
          supplyAt: "2026-11-27",
          branchId: ctx.member.branchIds[0],
          customerId,
          lines,
          overallDiscount: "15",
          bankId: bank.id,
        };
        await assert.rejects(exec("quote.save", form(fields), restricted));
        await assert.rejects(
          exec(
            "quote.save",
            form({
              ...fields,
              overallDiscount: "0",
              lines: lines.map((l) => ({ ...l, unitPrice: "1" })),
            }),
            restricted,
          ),
        );
        const saved = await exec("quote.save", form(fields));
        const id = getId(saved.link);
        const draft = await root.bill.findUniqueOrThrow({ where: { id } });
        assert.equal(draft.total.toFixed(2), "285.00");
        await exec("quote.issue", form({ id }));
        await exec(
          "bank.save",
          form({
            id: bank.id,
            bankName: "Changed Bank",
            accountHolder: "Changed",
            accountNumber: "67890",
            iban: "",
            swift: "",
          }),
        );
        const issued = await root.bill.findUniqueOrThrow({ where: { id } });
        assert.equal((issued.snapshot as any).bank, undefined);
        await assert.rejects(
          scoped(userId, tenantId, false, (tx) =>
            tx.bill.update({ where: { id }, data: { overallDiscount: 0 } }),
          ),
        );
      },
    );
    await t.test(
      "service packages: item pricing, job steps, snapshots and validation",
      async () => {
        const items = [
          {
            name: "Entry permit",
            amount: "400",
            category: "government" as const,
            taxTreatment: "outside" as const,
          },
          {
            name: "Medical typing",
            amount: "100",
            category: "service" as const,
            taxTreatment: "standard" as const,
          },
        ];
        const fields = {
          name: "Employment package",
          kind: "package",
          category: "Visa",
          packageItems: items,
          estimatedCost: "0",
          checklist: "Passport",
        };
        const packageId = getId(
          (await exec("service.save", form(fields))).link,
        );
        const catalog = await root.service.findUniqueOrThrow({
          where: { id: packageId },
        });
        assert.equal(catalog.kind, "package");
        assert.equal(catalog.governmentFee.toFixed(2), "400.00");
        assert.equal(catalog.serviceFee.toFixed(2), "100.00");
        assert.equal(catalog.estimatedCost.toFixed(2), "500.00");
        assert.equal(packageTotals(items).total.toFixed(2), "500.00");
        const packageJob = getId(
          (
            await exec(
              "job.save",
              form({
                branchId: branch.id,
                customerId,
                serviceId: packageId,
                assigneeId: userId,
              }),
            )
          ).link,
        );
        const job = await root.job.findUniqueOrThrow({
          where: { id: packageJob },
        });
        assert.deepEqual(job.checklist, [
          { name: "Step 1: Entry permit", done: false },
          { name: "Step 2: Medical typing", done: false },
          { name: "Passport", done: false },
        ]);
        const billId = getId(
          (
            await exec(
              "quote.save",
              form({
                customerId,
                branchId: branch.id,
                lines: catalogLines({
                  ...catalog,
                  governmentFee: catalog.governmentFee.toString(),
                  serviceFee: catalog.serviceFee.toString(),
                  otherFee: catalog.otherFee.toString(),
                  packageItems: items,
                }),
                dueAt: "2099-01-01",
                supplyAt: "2026-11-27",
              }),
            )
          ).link,
        );
        await exec("quote.issue", form({ id: billId }));
        await exec(
          "service.save",
          form({
            ...fields,
            id: packageId,
            packageItems: [{ ...items[0], amount: "900" }],
          }),
        );
        const bill = await root.bill.findUniqueOrThrow({
          where: { id: billId },
        });
        assert.equal(bill.total.toFixed(2), "500.00");
        assert.equal((bill.lines as BillLine[]).length, 2);
        assert.deepEqual(
          (await root.job.findUniqueOrThrow({ where: { id: packageJob } }))
            .checklist,
          job.checklist,
        );
        await assert.rejects(
          exec(
            "service.save",
            form({ ...fields, name: "Empty package", packageItems: [] }),
          ),
        );
        await assert.rejects(
          exec(
            "service.save",
            form({
              ...fields,
              name: "Negative package",
              packageItems: [{ ...items[0], amount: "-1" }],
            }),
          ),
        );
        assert.equal(
          await scoped(userId, "", true, (tx) =>
            tx.service.count({ where: { id: packageId } }),
          ),
          0,
        );
      },
    );

    await t.test(
      "nested categories reject cycles and preserve tenant isolation",
      async () => {
        await exec("service.category.save", form({ name: "Visa categories" }));
        const parent = await root.serviceCategory.findFirstOrThrow({
          where: { tenantId, name: "Visa categories" },
        });
        await exec(
          "service.category.save",
          form({ name: "Employment", parentId: parent.id }),
        );
        const child = await root.serviceCategory.findFirstOrThrow({
          where: { tenantId, name: "Employment" },
        });
        await exec(
          "service.category.save",
          form({ name: "Inside UAE", parentId: child.id }),
        );
        await assert.rejects(
          exec(
            "service.category.save",
            form({ id: parent.id, name: parent.name, parentId: child.id }),
          ),
          /descendants/,
        );
        await assert.rejects(
          exec(
            "service.category.save",
            form({ name: "Employment", parentId: parent.id }),
          ),
          /already exists/,
        );
        await assert.rejects(
          exec(
            "service.category.save",
            form({
              name: "Invalid parent",
              parentId: "missing-tenant-category",
            }),
          ),
        );
        assert.equal(
          await scoped(userId, "", true, (tx) =>
            tx.serviceCategory.count({ where: { tenantId } }),
          ),
          0,
        );
      },
    );

    await t.test(
      "location prices allow the same service name in different emirates",
      async () => {
        const base = {
          name: "Location visa",
          category: "Visa",
          kind: "package",
          estimatedCost: "0",
        };
        const item = {
          name: "Application",
          amount: "100",
          category: "service",
          taxTreatment: "standard",
        };

        await exec("service.location.save", form({ name: "Ajman" }));
        await exec("service.location.save", form({ name: "Dubai" }));
        await exec("service.location.save", form({ name: "Custom free zone" }));
        const ajmanLocation = await root.serviceLocation.findFirstOrThrow({
          where: { tenantId, name: "Ajman" },
        });
        const dubaiLocation = await root.serviceLocation.findFirstOrThrow({
          where: { tenantId, name: "Dubai" },
        });
        assert.equal(
          await scoped(userId, "", true, (tx) =>
            tx.serviceLocation.count({ where: { tenantId } }),
          ),
          0,
        );
        await assert.rejects(
          exec("service.location.save", form({ name: "ajman" })),
          /already exists/,
        );
        const ajman = getId(
          (
            await exec(
              "service.save",
              form({
                ...base,
                locationId: ajmanLocation.id,
                packageItems: [item],
              }),
            )
          ).link,
        );
        const dubai = getId(
          (
            await exec(
              "service.save",
              form({
                ...base,
                locationId: dubaiLocation.id,
                packageItems: [{ ...item, amount: "200" }],
              }),
            )
          ).link,
        );
        const a = await root.service.findUniqueOrThrow({
          where: { id: ajman },
        });
        const d = await root.service.findUniqueOrThrow({
          where: { id: dubai },
        });
        assert.equal(a.serviceFee.toFixed(2), "100.00");
        assert.equal(d.serviceFee.toFixed(2), "200.00");
        assert.equal(serviceLabel(a), "Location visa (Ajman)");
        await assert.rejects(
          exec(
            "service.save",
            form({
              ...base,
              locationId: ajmanLocation.id,
              packageItems: [item],
            }),
          ),
        );
        await assert.rejects(
          exec(
            "service.save",
            form({ ...base, locationId: "invalid", packageItems: [item] }),
          ),
        );
        const jobId = getId(
          (
            await exec(
              "job.save",
              form({
                branchId: branch.id,
                customerId,
                serviceId: ajman,
                assigneeId: userId,
              }),
            )
          ).link,
        );
        assert.equal(
          (await root.job.findUniqueOrThrow({ where: { id: jobId } })).title,
          "Location visa (Ajman)",
        );
        await exec(
          "service.location.save",
          form({ id: ajmanLocation.id, name: "Ajman Free Zone" }),
        );
        assert.equal(
          (await root.service.findUniqueOrThrow({ where: { id: ajman } }))
            .location,
          "Ajman Free Zone",
        );
        assert.equal(
          (await root.job.findUniqueOrThrow({ where: { id: jobId } })).title,
          "Location visa (Ajman)",
        );
      },
    );

    await t.test(
      "category deletion checks permission, children, service references and audit",
      async () => {
        const parent = await root.serviceCategory.findFirstOrThrow({
          where: { tenantId, name: "Visa categories" },
        });
        await assert.rejects(
          exec("service.category.delete", form({ id: parent.id })),
          /subcategories/,
        );
        const used = await root.service.findUniqueOrThrow({
          where: { id: serviceId },
        });
        await assert.rejects(
          exec("service.category.delete", form({ id: used.categoryId })),
          /assigned/,
        );
        await exec("service.category.save", form({ name: "Delete me" }));
        const empty = await root.serviceCategory.findFirstOrThrow({
          where: { tenantId, name: "Delete me" },
        });
        await assert.rejects(
          exec("service.category.delete", form({ id: empty.id }), {
            ...ctx,
            role: { ...ctx.role, owner: false, permissions: ["services.view"] },
          }),
        );
        const request = form({ id: empty.id });
        await exec("service.category.delete", request);
        await exec("service.category.delete", request);
        assert.equal(
          await root.serviceCategory.count({ where: { id: empty.id } }),
          0,
        );
        assert.equal(
          await root.audit.count({
            where: { tenantId, action: "service.category.delete" },
          }),
          1,
        );
        await assert.rejects(
          exec("service.category.delete", form({ id: "unknown-category" })),
        );
      },
    );
    const draftFields = () => ({
      customerId,
      branchId: branch.id,
      lines: [line("100", "3")],
      supplyAt: "2026-11-27",
      dueAt: "2099-01-01",
      terms: "Payment terms",
    });
    await t.test(
      "quotation issue, snapshot and exactly-once conversion",
      async () => {
        quoteId = getId((await exec("quote.save", form(draftFields()))).link);
        await exec("quote.issue", form({ id: quoteId }));
        await root.customer.update({
          where: { id: customerId },
          data: { name: "Updated Client" },
        });
        const quote = await root.bill.findUniqueOrThrow({
          where: { id: quoteId },
        });
        assert.equal((quote.snapshot as any).customer.name, "Client");
        await assert.rejects(
          scoped(userId, tenantId, false, (tx) =>
            tx.bill.update({ where: { id: quoteId }, data: { total: "1" } }),
          ),
        );
        await exec("quote.status", form({ id: quoteId, status: "accepted" }));
        invoiceId = getId(
          (await exec("quote.convert", form({ id: quoteId }))).link,
        );
        assert.equal(
          getId((await exec("quote.convert", form({ id: quoteId }))).link),
          invoiceId,
        );
        assert.equal(
          await root.bill.count({ where: { sourceQuoteId: quoteId } }),
          1,
        );
        await exec("invoice.issue", form({ id: invoiceId }));
        await assert.rejects(
          exec("invoice.save", form({ ...draftFields(), id: invoiceId })),
          /draft/,
        );
        await assert.rejects(
          exec(
            "sequence.save",
            form({
              branchId: branch.id,
              kind: "invoice",
              prefix: "NEW",
              nextValue: "1",
            }),
          ),
          /first issuance/,
        );
      },
    );
    let receiptA = "",
      receiptB = "";
    await t.test(
      "partial receipts, advances, idempotency and overallocation rejection",
      async () => {
        const f = form({
          customerId,
          branchId: branch.id,
          amount: "100",
          method: "cash",
          reference: `A-${suffix}`,
          paidAt: "2026-11-27",
          allocations: [{ invoiceId, amount: "100" }],
        });
        const first = await exec("receipt.create", f);
        receiptA = getId(first.link);
        assert.deepEqual(await exec("receipt.create", f), first);
        assert.equal(
          await scoped(userId, tenantId, false, (tx) =>
            due(tx, tenantId, invoiceId),
          ).then((x) => x.toFixed(2)),
          "215.00",
        );
        receiptB = getId(
          (
            await exec(
              "receipt.create",
              form({
                customerId,
                branchId: branch.id,
                amount: "250",
                method: "bank",
                reference: `B-${suffix}`,
                paidAt: "2026-11-27",
                allocations: [{ invoiceId, amount: "215" }],
              }),
            )
          ).link,
        );
        assert.equal(
          await scoped(userId, tenantId, false, (tx) =>
            available(tx, tenantId, receiptB),
          ).then((x) => x.toFixed(2)),
          "35.00",
        );
        await assert.rejects(
          exec(
            "receipt.allocate",
            form({ id: receiptB, allocations: [{ invoiceId, amount: "1" }] }),
          ),
          /exceeds/,
        );
        await assert.rejects(
          exec(
            "receipt.refund",
            form({ id: receiptB, amount: "36", reason: "Too much" }),
          ),
          /exceeds/,
        );
      },
    );
    await t.test(
      "credit note releases funds; refunds and reversals preserve history",
      async () => {
        const invoice = await root.bill.findUniqueOrThrow({
          where: { id: invoiceId },
        });
        const l = (invoice.lines as BillLine[])[0];
        await exec(
          "invoice.credit",
          form({
            id: invoiceId,
            quantities: { [l.id]: "1" },
            reason: "One application cancelled",
          }),
        );
        assert.equal(
          await scoped(userId, tenantId, false, (tx) =>
            due(tx, tenantId, invoiceId),
          ).then((x) => x.toFixed(2)),
          "0.00",
        );
        const amounts = await scoped(userId, tenantId, false, async (tx) => [
          await available(tx, tenantId, receiptA),
          await available(tx, tenantId, receiptB),
        ]);
        assert.equal(amounts[0].plus(amounts[1]).toFixed(2), "140.00");
        const receipt = amounts[0].gte(20) ? receiptA : receiptB;
        await exec(
          "receipt.refund",
          form({ id: receipt, amount: "20", reason: "Customer refund" }),
        );
        await assert.rejects(
          exec(
            "receipt.reverse",
            form({ id: receipt, reason: "Cannot reverse refunded payment" }),
          ),
          /refunded/,
        );
        await assert.rejects(
          exec(
            "invoice.credit",
            form({
              id: invoiceId,
              quantities: { [l.id]: "3" },
              reason: "Exceeds remaining",
            }),
          ),
          /exceeds/,
        );
        assert.equal(await root.receipt.count({ where: { tenantId } }), 2);
      },
    );
    await t.test(
      "concurrent allocations cannot spend an advance twice",
      async () => {
        const id = getId(
          (await exec("invoice.save", form(draftFields()))).link,
        );
        await exec("invoice.issue", form({ id }));
        const r = getId(
          (
            await exec(
              "receipt.create",
              form({
                customerId,
                branchId: branch.id,
                amount: "10",
                method: "cash",
                reference: `race-${suffix}`,
                paidAt: "2026-11-27",
                allocations: [],
              }),
            )
          ).link,
        );
        const attempts = await Promise.allSettled([
          exec(
            "receipt.allocate",
            form({ id: r, allocations: [{ invoiceId: id, amount: "8" }] }),
          ),
          exec(
            "receipt.allocate",
            form({ id: r, allocations: [{ invoiceId: id, amount: "8" }] }),
          ),
        ]);
        assert.equal(
          attempts.filter((a) => a.status === "fulfilled").length,
          1,
        );
        assert.equal(
          await scoped(userId, tenantId, false, (tx) =>
            available(tx, tenantId, r),
          ).then((x) => x.toFixed(2)),
          "2.00",
        );
        await exec(
          "receipt.reverse",
          form({ id: r, reason: "Incorrect collection" }),
        );
        assert.equal(
          await scoped(userId, tenantId, false, (tx) =>
            due(tx, tenantId, id),
          ).then((x) => x.toFixed(2)),
          "315.00",
        );
        assert.equal(
          await scoped(userId, tenantId, false, (tx) =>
            available(tx, tenantId, r),
          ).then((x) => x.toFixed(2)),
          "0.00",
        );
      },
    );
    await t.test(
      "jobs enforce assignment, checklist and valid statuses",
      async () => {
        const jobId = getId(
          (
            await exec(
              "job.save",
              form({
                customerId,
                branchId: branch.id,
                serviceId,
                assigneeId: userId,
                title: "Application",
                notes: "",
                dueAt: "2099-01-01",
              }),
            )
          ).link,
        );
        await assert.rejects(
          exec(
            "job.update",
            form({
              id: jobId,
              status: "not-a-status",
              assigneeId: userId,
              eventNote: "Skip",
            }),
          ),
          /Unknown job status/,
        );
        await assert.rejects(
          exec(
            "job.update",
            form({
              id: jobId,
              status: "ready",
              assigneeId: userId,
              eventNote: "Missing docs",
            }),
          ),
          /checklist/,
        );
        const ready = form({
          id: jobId,
          status: "ready",
          assigneeId: userId,
          eventNote: "Passport checked",
        });
        ready.append("checklist", "Passport");
        await exec("job.update", ready);
        assert.equal(await root.jobEvent.count({ where: { jobId } }), 2);
        const restricted = {
          ...ctx,
          role: {
            ...ctx.role,
            owner: false,
            permissions: ["jobs.manage", "jobs.view"],
          },
          member: { ...ctx.member, branchIds: [otherBranch] },
        };
        await assert.rejects(
          scoped(userId, tenantId, false, (tx) =>
            checkJob(tx, restricted, jobId),
          ),
          /Branch access denied/,
        );
      },
    );
    await t.test(
      "issue invoice and collect payment atomically, once, with permission checks",
      async () => {
        const saved = await exec(
          "invoice.save",
          form({
            branchId: otherBranch,
            customerId,
            lines: [{ ...line("105"), taxInclusive: true }],
            supplyAt: "2026-11-27",
            dueAt: "2026-12-11",
          }),
        );
        const id = getId(saved.link);
        const issue = form({ id, receivePayment: "true", method: "bank" });
        const restricted = {
          ...ctx,
          role: {
            ...ctx.role,
            owner: false,
            permissions: ["invoices.view", "invoices.issue"],
          },
          member: { ...ctx.member, branchIds: [otherBranch] },
        };
        await assert.rejects(exec("invoice.issue", issue, restricted));
        assert.equal(
          (await root.bill.findUniqueOrThrow({ where: { id } })).status,
          "draft",
        );
        await assert.rejects(
          exec(
            "invoice.issue",
            form({
              id,
              receivePayment: "true",
              method: "bank",
              accountId: "inaccessible-account",
            }),
          ),
        );
        assert.equal(
          (await root.bill.findUniqueOrThrow({ where: { id } })).status,
          "draft",
        );
        await exec("invoice.issue", issue);
        await exec("invoice.issue", issue);
        const rows = await root.allocation.findMany({
          where: { tenantId, invoiceId: id },
        });
        assert.equal(rows.length, 1);
        assert.equal(rows[0].amount.toFixed(2), "105.00");
        const movements = await root.moneyEntry.findMany({
          where: {
            tenantId,
            sourceType: "receipt",
            sourceId: rows[0].receiptId,
          },
        });
        assert.equal(movements.length, 1);
        assert.equal(movements[0].amount.toFixed(2), "105.00");
        assert.equal(
          (
            await scoped(userId, tenantId, false, (tx) => due(tx, tenantId, id))
          ).toFixed(2),
          "0.00",
        );
      },
    );
    await t.test(
      "one invoice job keeps all items and queues completion exactly once",
      async () => {
        const saved = await exec(
          "invoice.save",
          form({
            branchId: branch.id,
            customerId,
            lines: [
              line("100"),
              {
                ...line("50"),
                id: "second",
                description: "Second custom service",
              },
            ],
            supplyAt: "2026-11-27",
            dueAt: "2026-12-11",
          }),
        );
        const billId = getId(saved.link);
        await exec(
          "invoice.issue",
          form({ id: billId, receivePayment: "false" }),
        );
        assert.equal(
          (
            await scoped(userId, tenantId, false, (tx) =>
              due(tx, tenantId, billId),
            )
          ).toFixed(2),
          "157.50",
        );
        const first = await exec(
          "invoice.job",
          form({ id: billId, assigneeId: userId }),
        );
        const second = await exec(
          "invoice.job",
          form({ id: billId, assigneeId: userId }),
        );
        assert.equal(first.link, second.link);
        const jobId = getId(first.link);
        const job = await root.job.findUniqueOrThrow({ where: { id: jobId } });
        assert.equal((job.items as unknown[]).length, 2);
        assert.equal(job.customerId, customerId);
        assert.ok(job.applicantRecordId);
        await assert.rejects(
          exec("invoice.job", form({ id: billId, assigneeId: userId }), {
            ...ctx,
            role: { ...ctx.role, owner: false, permissions: ["invoices.view"] },
          }),
          /permission/,
        );
        await assert.rejects(
          exec(
            "job.update",
            form({
              id: jobId,
              assigneeId: userId,
              status: "On Hold",
              eventNote: "",
            }),
          ),
        );
        await exec(
          "job.update",
          form({
            id: jobId,
            assigneeId: userId,
            status: "Data Collected",
            eventNote: "Collected applicant details",
            notify: "on",
            applicantInfo: "Applicant details verified",
          }),
        );
        assert.equal(
          await root.notification.count({
            where: { tenantId, entityId: jobId },
          }),
          0,
        );
        const done = form({
          id: jobId,
          assigneeId: userId,
          status: "Application Completed",
          eventNote: "All services completed",
        });
        const staffContext = {
          ...ctx,
          role: {
            ...ctx.role,
            owner: false,
            permissions: ["jobs.manage", "jobs.view"],
          },
        };
        await exec("job.update", done, staffContext);
        await exec("job.update", done, staffContext);
        const notices = await root.notification.findMany({
          where: { tenantId, entityId: jobId },
        });
        assert.equal(notices.length, 1);
        assert.equal(notices[0].automatic, true);
        assert.equal(notices[0].channel, "email");
        assert.equal(notices[0].actorId, userId);
        assert.equal(notices[0].status, "failed");
        assert.match(notices[0].error, /email/i);
        assert.equal(await root.jobEvent.count({ where: { jobId } }), 3);
        await assert.rejects(
          root.job.create({
            data: {
              tenantId,
              branchId: branch.id,
              customerId,
              billId,
              assigneeId: userId,
              title: "Duplicate",
            },
          }),
        );
      },
    );
    await t.test(
      "blueprint: branch prices, applicants, per-service applications, split payments, cancellation and reserved refunds",
      async () => {
        const b = await root.branch.create({
          data: { tenantId, name: "Blueprint", code: "BLUE" },
        });
        const c = await root.customer.create({
          data: {
            tenantId,
            name: "Family payer",
            phone: "0507654321",
            address: "Dubai",
          },
        });
        const applicant = await exec(
          "applicant.save",
          form({
            customerId: c.id,
            name: "Family applicant",
            relationship: "child",
          }),
        );
        assert.ok(applicant.success);
        const a = await root.applicant.findFirstOrThrow({
          where: { tenantId, customerId: c.id },
        });
        const service = await root.service.findUniqueOrThrow({
          where: { id: serviceId },
        });
        await exec(
          "service.price",
          form({
            serviceId,
            branchId: b.id,
            component: "service",
            amount: "120",
          }),
        );
        await assert.rejects(
          exec(
            "service.price",
            form({
              serviceId,
              branchId: b.id,
              component: "government",
              amount: "1",
            }),
          ),
        );
        const catalog = catalogLines({
          ...service,
          governmentFee: service.governmentFee.toString(),
          serviceFee: "120",
          otherFee: "0",
          packageItems: [],
        });
        const saved = await exec(
          "invoice.save",
          form({
            customerId: c.id,
            applicantRecordId: a.id,
            branchId: b.id,
            lines: catalog,
            supplyAt: "2026-11-27",
            dueAt: "2099-01-01",
            overallDiscount: "20",
          }),
        );
        const id = getId(saved.link);
        const draft = await root.bill.findUniqueOrThrow({ where: { id } });
        assert.equal(draft.total.toFixed(2), "300.00");
        const issue = form({
          id,
          receivePayment: "true",
          paymentEntries: [
            {
              method: "bank",
              amount: "30",
              accountId: "",
              reference: "blue-bank",
            },
            {
              method: "card",
              amount: "20",
              accountId: "",
              reference: "blue-card",
            },
          ],
        });
        await exec("invoice.issue", issue);
        await exec("invoice.issue", issue);
        assert.equal(
          await root.job.count({ where: { tenantId, billId: id } }),
          0,
        );
        await exec("invoice.job", form({ id, assigneeId: userId }));
        await exec("invoice.job", form({ id, assigneeId: userId }));
        const apps = await root.job.findMany({
          where: { tenantId, billId: id },
        });
        assert.equal(apps.length, 1);
        assert.equal(apps[0].applicantRecordId, a.id);
        assert.equal(apps[0].assigneeId, userId);
        const receipts = await root.receipt.findMany({
          where: { tenantId, customerId: c.id },
        });
        assert.equal(receipts.length, 2);
        await exec(
          "invoice.cancel",
          form({ id, reason: "Applicant changed plans", settlement: "refund" }),
        );
        assert.equal(
          (await root.bill.findUniqueOrThrow({ where: { id } })).status,
          "cancelled",
        );
        for (const r of receipts)
          assert.equal(
            (
              await scoped(userId, tenantId, false, (tx) =>
                available(tx, tenantId, r.id),
              )
            ).toFixed(2),
            "0.00",
          );
        assert.equal(
          await root.approval.count({
            where: {
              tenantId,
              kind: "receipt.refund",
              targetId: { in: receipts.map((r) => r.id) },
              status: "submitted",
            },
          }),
          2,
        );
        const pending = await root.approval.findFirstOrThrow({
          where: { tenantId, targetId: receipts[0].id, status: "submitted" },
        });
        await assert.rejects(
          exec(
            "approval.review",
            form({
              id: pending.id,
              status: "approved",
              reason: "Self",
              ownerOverride: "on",
            }),
          ),
          /different approver/,
        );
        const cloned = await exec("document.clone", form({ id }));
        const copy = await root.bill.findUniqueOrThrow({
          where: { id: getId(cloned.link) },
        });
        assert.equal(copy.status, "draft");
        assert.equal(copy.number, null);
        assert.equal(copy.clonedFromId, id);
        await assert.rejects(
          exec(
            "invoice.cancel",
            form({ id, reason: "Again", settlement: "credit" }),
          ),
        );
        const other = await root.branch.create({
          data: { tenantId, name: "Credit destination", code: "CDEST" },
        });
        const newBill = getId(
          (
            await exec(
              "invoice.save",
              form({
                customerId: c.id,
                applicantRecordId: a.id,
                branchId: other.id,
                lines: [{ ...line("40"), taxInclusive: true }],
                supplyAt: "2026-11-27",
                dueAt: "2099-01-01",
              }),
            )
          ).link,
        );
        await exec("invoice.issue", form({ id: newBill }));
        const advance = getId(
          (
            await exec(
              "receipt.create",
              form({
                branchId: b.id,
                customerId: c.id,
                amount: "20",
                method: "bank",
                reference: "TRANSFER-ADV",
                paidAt: new Date().toISOString(),
                allocations: [],
              }),
            )
          ).link,
        );
        const beforeEntries = await root.moneyEntry.count({
          where: { tenantId },
        });
        await exec(
          "credit.transfer",
          form({
            receiptId: advance,
            invoiceId: newBill,
            amount: "15",
            reason: "Customer visiting another branch",
          }),
        );
        assert.equal(
          await root.moneyEntry.count({ where: { tenantId } }),
          beforeEntries,
        );
        assert.equal(
          (
            await scoped(userId, tenantId, false, (tx) =>
              available(tx, tenantId, advance),
            )
          ).toFixed(2),
          "5.00",
        );
        assert.equal(
          (
            await scoped(userId, tenantId, false, (tx) =>
              due(tx, tenantId, newBill),
            )
          ).toFixed(2),
          "25.00",
        );
      },
    );

    await t.test(
      "company VAT is enforced, stale drafts require review and issued PDFs stay frozen",
      async () => {
        const enabledCtx = ctx;
        const disabledCtx = {
          ...ctx,
          tenant: { ...ctx.tenant, vatEnabled: false, vatRevision: 1 },
        };
        const input = {
          customerId,
          applicantRecordId: "self",
          branchId: ctx.member.branchIds[0],
          supplyAt: new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Dubai",
          }).format(new Date()),
          dueAt: "2028-01-01",
          lines: [{ ...line("105"), taxInclusive: true }],
          bankId: "forged-bank",
        };
        const id = getId(
          (await exec("quote.save", form(input), disabledCtx)).link,
        );
        const draft = await root.bill.findUniqueOrThrow({ where: { id } });
        assert.equal(draft.tax.toFixed(2), "0.00");
        assert.equal(draft.total.toFixed(2), "105.00");
        assert.equal(draft.bankId, null);
        assert.equal(draft.vatEnabled, false);
        await assert.rejects(
          exec("quote.issue", form({ id }), enabledCtx),
          /VAT settings changed/,
        );
        await exec("quote.issue", form({ id }), disabledCtx);
        const read = () =>
          scoped(userId, tenantId, false, (tx) =>
            loadPrintDocument(tx, enabledCtx, "bill", id),
          );
        const original = await documentHtml(await read());
        assert(!original.includes("Net excluding VAT"));
        assert(!original.includes("VAT after discount"));
        assert(!original.includes("Bank details"));
        assert(!original.includes("TRN /"));
        await root.tenant.update({
          where: { id: tenantId },
          data: { vatEnabled: true, vatRevision: 2 },
        });
        assert.equal(await documentHtml(await read()), original);
        const taxable = getId(
          (await exec("quote.save", form(input), enabledCtx)).link,
        );
        const taxableBill = await root.bill.findUniqueOrThrow({
          where: { id: taxable },
        });
        assert.equal(taxableBill.tax.toFixed(2), "5.00");
        assert.equal(taxableBill.total.toFixed(2), "105.00");
        const limited = {
          ...ctx,
          role: {
            ...ctx.role,
            owner: false,
            permissions: [
              "quotes.create",
              "customers.edit",
              "pricing.override",
            ],
          },
        };
        const forced = getId(
          (
            await exec(
              "quote.save",
              form({
                ...input,
                lines: [
                  { ...line("105"), taxInclusive: true, taxTreatment: "zero" },
                ],
              }),
              limited,
            )
          ).link,
        );
        assert.equal(
          (
            await root.bill.findUniqueOrThrow({ where: { id: forced } })
          ).tax.toFixed(2),
          "5.00",
        );
      },
    );
    await t.test(
      "linked applicants retain details and Self is reused without identity disclosure",
      async () => {
        const f = form({
          customerId,
          name: "Applicant Parent",
          relationship: "parent",
          phone: "0501231234",
          passport: "P-123",
          emiratesId: "784-123",
          details: "Contact in evening",
        });
        const row = await scoped(userId, tenantId, false, (tx) =>
          saveApplicant(tx, ctx, f),
        );
        assert.equal(row.phone, "0501231234");
        assert.equal(row.details, "Contact in evening");
        const restricted = {
          ...ctx,
          role: { ...ctx.role, owner: false, permissions: ["customers.edit"] },
        };
        await assert.rejects(
          scoped(userId, tenantId, false, (tx) =>
            saveApplicant(tx, restricted, f),
          ),
          /Identity document access/,
        );
        const first = await scoped(userId, tenantId, false, (tx) =>
          selfApplicant(tx, ctx, customerId),
        );
        const second = await scoped(userId, tenantId, false, (tx) =>
          selfApplicant(tx, ctx, customerId),
        );
        assert.equal(first.id, second.id);
        f.set("relationship", "other");
        await assert.rejects(
          scoped(userId, tenantId, false, (tx) => saveApplicant(tx, ctx, f)),
        );
        f.set("otherRelationship", "Guardian");
        const other = await scoped(userId, tenantId, false, (tx) =>
          saveApplicant(tx, ctx, f),
        );
        assert.equal(other.relationship, "Guardian");
      },
    );
  } finally {
    if (tenantId) {
      await root.$transaction(async (tx) => {
        await cleanupFinance(tx, tenantId);
        await tx.operation.deleteMany({ where: { tenantId } });
        await tx.paymentAdjustment.deleteMany({ where: { tenantId } });
        await tx.allocation.deleteMany({ where: { tenantId } });
        await tx.receipt.deleteMany({ where: { tenantId } });
        await tx.jobEvent.deleteMany({ where: { tenantId } });
        await tx.asset.deleteMany({ where: { tenantId } });
        await tx.job.deleteMany({ where: { tenantId } });
        await tx.bill.deleteMany({ where: { tenantId } });
        await tx.documentSequence.deleteMany({ where: { tenantId } });
        await tx.servicePrice.deleteMany({ where: { tenantId } });
        await tx.applicationWorkflow.deleteMany({ where: { tenantId } });
        await tx.service.deleteMany({ where: { tenantId } });
        await tx.applicant.deleteMany({ where: { tenantId } });
        await tx.customer.deleteMany({ where: { tenantId } });
        await tx.audit.deleteMany({ where: { tenantId } });
        await tx.membership.deleteMany({ where: { tenantId } });
        await tx.role.deleteMany({ where: { tenantId } });
        await tx.branch.deleteMany({ where: { tenantId } });
        await tx.tenant.delete({ where: { id: tenantId } });
        await tx.plan.delete({ where: { id: planId } });
        await tx.user.delete({ where: { id: userId } });
      });
    }
    await root.$disconnect();
    await db.$disconnect();
  }
});

test("repeated partial credits reconcile discounted lines without negative rounding residuals", () => {
  for (let cents = 1; cents <= 10; cents++)
    for (let qty = 1; qty <= 7; qty++)
      for (
        let discount = 0;
        discount <= cents * qty;
        discount += Math.max(1, Math.floor((cents * qty) / 4))
      ) {
        const original = calculateLines([
          {
            ...line((cents / 100).toFixed(2), String(qty)),
            discount: (discount / 100).toFixed(2),
          },
        ]).lines;
        const credited: BillLine[] = [];
        for (let part = 0; part < qty; part++) {
          const result = creditLines(original, credited, {
            [original[0].id]: "1",
          });
          credited.push(...result.lines);
          for (const l of result.lines) {
            assert(decimal(l.discount).gte(0));
            assert(decimal(l.net).gte(0));
            assert(decimal(l.tax).gte(0));
            assert(decimal(l.subtotal).eq(decimal(l.net).plus(l.discount)));
            assert(decimal(l.total).eq(decimal(l.net).plus(l.tax)));
          }
        }
        for (const key of [
          "subtotal",
          "discount",
          "net",
          "tax",
          "total",
        ] as const)
          assert(
            credited
              .reduce((n, l) => n.plus(l[key]), decimal(0))
              .eq(original[0][key]),
          );
      }
});
