import "dotenv/config";
import { loadReports } from "../src/lib/reports";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { db, scoped } from "../src/lib/db";
import { runOperation } from "../src/lib/operations";
import { loadFinance } from "../src/lib/finance-data";
import { today, expenseDue, accountBalance } from "../src/lib/finance-ledger";
import { presets } from "../src/lib/permissions";
import { hashPassword } from "../src/lib/crypto";
import type { TenantContext } from "../src/lib/auth";
import { cleanupFinance } from "./finance-cleanup";
const root = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DIRECT_DATABASE_URL }),
});
function f(data: Record<string, unknown>, key = randomUUID()) {
  const v = new FormData();
  v.set("requestKey", key);
  for (const [k, x] of Object.entries(data))
    v.set(k, typeof x === "string" ? x : JSON.stringify(x));
  return v;
}
test("milestone 3: financial integrity, approvals, closing and people permissions", async (t) => {
  const suffix = randomUUID(),
    tenant = await root.tenant.create({
      data: {
        name: "Finance test",
        address: "Dubai",
        slug: `finance-${suffix}`,
        renewsAt: new Date(Date.now() + 86400000),
        plan: {
          create: {
            name: `Finance ${suffix}`,
            monthlyPrice: 99,
            maxBranches: 5,
            maxUsers: 10,
            storageMb: 1,
          },
        },
      },
      include: { plan: true },
    }),
    tenantId = tenant.id;
  const branch = await root.branch.create({
      data: { tenantId, name: "Main", code: "MAIN" },
    }),
    other = await root.branch.create({
      data: { tenantId, name: "Other", code: "OTHER" },
    });
  const users: string[] = [];
  const context = async (name: string) => {
    const user = await root.user.create({
      data: {
        name,
        email: `${name.replaceAll(" ", "")}-${suffix}@example.test`,
        password: hashPassword(randomUUID()),
      },
    });
    users.push(user.id);
    const role = await root.role.create({
      data: {
        tenantId,
        name,
        owner: name === "Owner",
        permissions: presets[name],
      },
    });
    const member = await root.membership.create({
      data: {
        tenantId,
        userId: user.id,
        roleId: role.id,
        branchIds: [branch.id],
      },
    });
    return {
      tenant,
      userId: user.id,
      role,
      member: { ...member, role },
    } as TenantContext;
  };
  const owner = await context("Owner"),
    accountant = await context("Accountant"),
    manager = await context("Branch manager"),
    cashier = await context("Cashier"),
    staff = await context("Typing staff");
  const exec = (
    op: string,
    data: Record<string, unknown>,
    ctx = owner,
    key = randomUUID(),
  ) =>
    scoped(ctx.userId, tenantId, false, (tx) =>
      runOperation(
        tx,
        ctx,
        op,
        f(
          op === "invoice.save"
            ? {
                applicantRecordId: "new",
                applicantName: "Test applicant",
                applicantRelationship: "self",
                ...data,
              }
            : data,
          key,
        ),
      ),
    );
  const review = async (
    targetId: string,
    status = "approved",
    ctx = manager,
  ) => {
    const a = await root.approval.findFirstOrThrow({
      where: { tenantId, targetId, status: "submitted" },
    });
    return exec(
      "approval.review",
      {
        id: a.id,
        status,
        reason: "Checked supporting records",
        ...(ctx.role.owner ? { ownerOverride: "on" } : {}),
      },
      ctx,
    );
  };
  let expenseId = "",
    cashId = "",
    bankId = "",
    supplierId = "",
    categoryId = "";
  try {
    await t.test(
      "supplier and account setup; tenant/platform isolation",
      async () => {
        await exec("supplier.save", { name: "Stationery supplier" });
        supplierId = (
          await root.supplier.findFirstOrThrow({ where: { tenantId } })
        ).id;
        await exec("category.save", { name: "Office supplies" });
        categoryId = (
          await root.expenseCategory.findFirstOrThrow({ where: { tenantId } })
        ).id;
        await exec("account.create", {
          branchId: branch.id,
          name: "Drawer",
          kind: "cash",
          amount: "100",
          date: today(),
          reason: "Opening float",
        });
        await exec("account.create", {
          branchId: branch.id,
          name: "Bank",
          kind: "bank",
          amount: "1000",
          date: today(),
          reason: "Opening balance",
        });
        cashId = (
          await root.moneyAccount.findFirstOrThrow({
            where: { tenantId, kind: "cash" },
          })
        ).id;
        bankId = (
          await root.moneyAccount.findFirstOrThrow({
            where: { tenantId, kind: "bank" },
          })
        ).id;
        assert.equal(
          (
            await scoped(owner.userId, "wrong", false, (tx) =>
              tx.supplier.findMany(),
            )
          ).length,
          0,
        );
        assert.equal(
          (
            await scoped(owner.userId, tenantId, true, (tx) =>
              tx.moneyAccount.findMany(),
            )
          ).length,
          0,
        );
        await assert.rejects(
          exec(
            "income.create",
            {
              accountId: cashId,
              amount: "1",
              date: today(),
              reason: "No permission",
            },
            staff,
          ),
          /permission/,
        );
        const isolated = await root.moneyAccount.create({
          data: {
            tenantId,
            branchId: other.id,
            name: "Other bank",
            kind: "bank",
          },
        });
        await assert.rejects(
          exec(
            "income.create",
            {
              accountId: isolated.id,
              amount: "1",
              date: today(),
              reason: "Wrong branch",
            },
            accountant,
          ),
          /Branch access/,
        );
      },
    );
    await t.test(
      "draft, attachment quota, submit and approval separation",
      async () => {
        const result = await exec(
          "expense.save",
          {
            branchId: branch.id,
            supplierId,
            categoryId,
            reference: "BILL-1",
            description: "Office supplies",
            billDate: today(),
            net: "100",
            tax: "5",
          },
          accountant,
        );
        expenseId = new URL(result.link!, "http://local").searchParams.get(
          "id",
        )!;
        await assert.rejects(
          exec(
            "expense.pay",
            {
              id: expenseId,
              accountId: bankId,
              amount: "10",
              date: today(),
              reference: "EARLY",
            },
            accountant,
          ),
          /Approve/,
        );
        await exec("expense.submit", { id: expenseId }, accountant);
        const a = await root.approval.findFirstOrThrow({
          where: { tenantId, targetId: expenseId },
        });
        const self = {
          ...accountant,
          role: {
            ...accountant.role,
            permissions: [...accountant.role.permissions, "expenses.approve"],
          },
        };
        await assert.rejects(
          exec(
            "approval.review",
            { id: a.id, status: "approved", reason: "Self" },
            self,
          ),
          /Self-approval/,
        );
        await review(expenseId);
        await assert.rejects(
          exec("expense.save", {
            id: expenseId,
            branchId: branch.id,
            supplierId,
            categoryId,
            reference: "BILL-1",
            description: "Changed",
            billDate: today(),
            net: "1",
            tax: "0",
          }),
          /Only drafts/,
        );
      },
    );
    await t.test(
      "partial payments, duplicate protection and concurrent overpayment",
      async () => {
        const key = randomUUID(),
          data = {
            id: expenseId,
            accountId: bankId,
            amount: "40",
            date: today(),
            reference: "PAY-1",
          };
        await exec("expense.pay", data, accountant, key);
        await exec("expense.pay", data, accountant, key);
        assert.equal(
          await root.expensePayment.count({ where: { tenantId } }),
          1,
        );
        const race = await Promise.allSettled([
          exec(
            "expense.pay",
            { ...data, amount: "50", reference: "RACE-A" },
            accountant,
          ),
          exec(
            "expense.pay",
            { ...data, amount: "50", reference: "RACE-B" },
            accountant,
          ),
        ]);
        assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
        assert.equal(
          (
            await scoped(owner.userId, tenantId, false, (tx) =>
              expenseDue(tx, tenantId, expenseId),
            )
          ).toFixed(2),
          "15.00",
        );
      },
    );
    await t.test(
      "credits and payment reversals leave immutable original history",
      async () => {
        await exec(
          "expense.credit",
          {
            id: expenseId,
            net: "10",
            tax: "0",
            date: today(),
            reason: "Supplier correction",
          },
          accountant,
        );
        await review(expenseId);
        assert.equal(
          (
            await scoped(owner.userId, tenantId, false, (tx) =>
              expenseDue(tx, tenantId, expenseId),
            )
          ).toFixed(2),
          "5.00",
        );
        const pay = await root.expensePayment.findFirstOrThrow({
          where: { tenantId, reference: "PAY-1" },
        });
        await exec(
          "expense.reverse",
          { id: pay.id, date: today(), reason: "Incorrect payment" },
          accountant,
        );
        await assert.rejects(
          exec(
            "expense.reverse",
            { id: pay.id, date: today(), reason: "Duplicate" },
            accountant,
          ),
          /already reversed/,
        );
        await assert.rejects(
          scoped(owner.userId, tenantId, false, (tx) =>
            tx.expensePayment.update({
              where: { id: pay.id },
              data: { amount: 1 },
            }),
          ),
        );
      },
    );
    await t.test("income, transfers and reversal reconciliation", async () => {
      await exec(
        "income.create",
        {
          accountId: bankId,
          amount: "25",
          date: today(),
          reason: "Other income",
        },
        accountant,
      );
      const income = await root.moneyEntry.findFirstOrThrow({
        where: { tenantId, sourceType: "income" },
      });
      await exec(
        "income.reverse",
        { id: income.id, date: today(), reason: "Duplicate record" },
        accountant,
      );
      await assert.rejects(
        exec(
          "income.reverse",
          { id: income.id, date: today(), reason: "Again" },
          accountant,
        ),
        /already reversed/,
      );
      await exec(
        "account.transfer",
        {
          fromId: bankId,
          toId: cashId,
          amount: "20",
          date: today(),
          reason: "Top up float",
        },
        accountant,
      );
      const transfer = await root.moneyTransfer.findFirstOrThrow({
        where: { tenantId },
      });
      assert.equal(
        (
          await root.moneyEntry.aggregate({
            where: { tenantId, sourceType: "transfer", sourceId: transfer.id },
            _sum: { amount: true },
          })
        )._sum.amount?.toFixed(2),
        "0.00",
      );
      await exec(
        "transfer.reverse",
        { id: transfer.id, date: today(), reason: "Transfer entered in error" },
        accountant,
      );
      assert.equal(
        (
          await scoped(owner.userId, tenantId, false, (tx) =>
            accountBalance(tx, tenantId, cashId),
          )
        ).toFixed(2),
        "100.00",
      );
    });
    await t.test(
      "existing receipts and credit notes require approval before posting",
      async () => {
        const customer = await root.customer.create({
          data: { tenantId, name: "Payment client", address: "Dubai" },
        });
        const lineId = randomUUID();
        const draft = await exec("invoice.save", {
          branchId: branch.id,
          customerId: customer.id,
          supplyAt: today(),
          dueAt: today(),
          lines: [
            {
              id: lineId,
              description: "Service",
              arabicDescription: "",
              category: "service",
              quantity: "1",
              unitPrice: "50",
              discount: "0",
              taxTreatment: "outside",
            },
          ],
        });
        const invoiceId = new URL(draft.link!, "http://local").searchParams.get(
          "id",
        )!;
        await exec("invoice.issue", { id: invoiceId });
        const receipt = await exec(
          "receipt.create",
          {
            branchId: branch.id,
            customerId: customer.id,
            accountId: bankId,
            method: "bank",
            amount: "80",
            reference: "COLLECTION",
            paidAt: today(),
            allocations: [{ invoiceId, amount: "50" }],
          },
          accountant,
        );
        const receiptId = new URL(
          receipt.link!,
          "http://local",
        ).searchParams.get("id")!;
        await exec(
          "receipt.refund",
          { id: receiptId, amount: "10", reason: "Return advance" },
          accountant,
        );
        assert.equal(
          await root.paymentAdjustment.count({ where: { tenantId } }),
          0,
        );
        await review(receiptId);
        assert.equal(
          await root.paymentAdjustment.count({ where: { tenantId } }),
          1,
        );
        await exec(
          "invoice.credit",
          {
            id: invoiceId,
            quantities: { [lineId]: "1" },
            reason: "Cancelled service",
          },
          accountant,
        );
        assert.equal(
          await root.bill.count({ where: { tenantId, kind: "credit" } }),
          0,
        );
        await review(invoiceId);
        assert.equal(
          await root.bill.count({ where: { tenantId, kind: "credit" } }),
          1,
        );
        const a = await root.approval.findFirstOrThrow({
          where: { tenantId, targetId: invoiceId, status: "approved" },
        });
        await assert.rejects(
          exec(
            "approval.review",
            { id: a.id, status: "approved", reason: "Repeat" },
            manager,
          ),
          /already reviewed/,
        );
      },
    );
    await t.test(
      "customer documents and linked company employees; sensitive access",
      async () => {
        const company = await root.customer.create({
            data: { tenantId, kind: "company", name: "Acme" },
          }),
          person = await root.customer.create({
            data: { tenantId, name: "Employee of Acme", companyId: company.id },
          });
        await exec(
          "customer.document",
          {
            customerId: person.id,
            kind: "visa",
            number: "V123",
            visaType: "employment",
            issuedOn: "2026-01-01",
            expiresOn: "2028-01-01",
          },
          staff,
        );
        await exec(
          "customer.document",
          {
            customerId: person.id,
            kind: "passport",
            number: "P123",
            expiresOn: "2030-01-01",
          },
          staff,
        );
        await assert.rejects(
          exec(
            "customer.document",
            { customerId: person.id, kind: "passport", number: "P123" },
            cashier,
          ),
          /permission/,
        );
        await assert.rejects(
          exec("customer.document", {
            customerId: company.id,
            kind: "passport",
            number: "P123",
          }),
          /personal documents/,
        );
        await assert.rejects(
          exec("customer.document", {
            customerId: person.id,
            kind: "visa",
            number: "V123",
            visaType: "employment",
            issuedOn: "2027-01-01",
            expiresOn: "2026-01-01",
          }),
          /Expiry/,
        );
        await exec("employee.save", {
          branchId: branch.id,
          userId: staff.userId,
          staffNumber: "STAFF-1",
          name: "Typing operator",
          jobTitle: "Typist",
          active: "true",
        });
        assert.equal(await root.employee.count({ where: { tenantId } }), 1);
        const employee = await root.employee.findFirstOrThrow({
          where: { tenantId },
        });
        const employeeDoc = {
          employeeId: employee.id,
          kind: "visa",
          number: "EMP-V123",
          visaType: "visit",
          issuedOn: "2026-01-01",
          expiresOn: "2026-12-31",
          issuer: "Immigration",
        };
        await exec("employee.document", employeeDoc);
        assert.equal(
          await root.employeeDocument.count({
            where: { tenantId, employeeId: employee.id },
          }),
          1,
        );
        assert.equal(await db.employeeDocument.count(), 0);
        await assert.rejects(
          exec("employee.document", {
            ...employeeDoc,
            expiresOn: "2025-12-31",
          }),
          /Expiry/,
        );
        await assert.rejects(exec("employee.document", employeeDoc, staff));
      },
    );
    await t.test(
      "cash shift, discrepancy reasons and reviewer approval",
      async () => {
        await exec("shift.open", { accountId: cashId }, cashier);
        await assert.rejects(
          exec("shift.open", { accountId: cashId }, cashier),
        );
        const shift = await root.cashShift.findFirstOrThrow({
          where: { tenantId },
        });
        const customer = await root.customer.findFirstOrThrow({
          where: { tenantId, name: "Payment client" },
        });
        const receipt = await exec(
          "receipt.create",
          {
            branchId: branch.id,
            customerId: customer.id,
            accountId: cashId,
            amount: "20",
            method: "cash",
            reference: "CASH-COLLECTION",
            paidAt: today(),
            allocations: [],
          },
          cashier,
        );
        const receiptId = new URL(
          receipt.link!,
          "http://local",
        ).searchParams.get("id")!;
        await exec(
          "receipt.refund",
          { id: receiptId, amount: "5", reason: "Approved cash refund" },
          accountant,
        );
        await review(receiptId);
        await assert.rejects(
          exec("shift.submit", { id: shift.id, counted: "113" }, cashier),
        );
        await exec(
          "shift.submit",
          { id: shift.id, counted: "113", reason: "Two dirhams short" },
          cashier,
        );
        await assert.rejects(
          exec(
            "income.create",
            {
              accountId: cashId,
              amount: "1",
              date: today(),
              reason: "Drawer locked",
            },
            accountant,
          ),
          /awaiting approval/,
        );
        await review(shift.id);
        const closed = await root.cashShift.findUniqueOrThrow({
          where: { id: shift.id },
        });
        assert.equal(closed.discrepancy?.toFixed(2), "-2.00");
        assert.equal(closed.expected?.toFixed(2), "115.00");
      },
    );
    await t.test(
      "daily close freezes dates, owner-only audited reopen and resubmission",
      async () => {
        const result = await exec(
          "closing.submit",
          { branchId: branch.id, date: today(), reason: "End of day" },
          manager,
        );
        const approvalId = new URL(
          result.link!,
          "http://local",
        ).searchParams.get("id")!;
        const close = await root.dailyClosing.findFirstOrThrow({
          where: { tenantId, status: "submitted" },
        });
        await assert.rejects(
          exec(
            "approval.review",
            { id: approvalId, status: "approved", reason: "Self" },
            manager,
          ),
          /Self-approval/,
        );
        await assert.rejects(
          exec(
            "income.create",
            { accountId: bankId, amount: "1", date: today(), reason: "Locked" },
            accountant,
          ),
          /locked/,
        );
        await review(close.id, "approved", owner);
        await assert.rejects(
          exec(
            "closing.reopen",
            { id: close.id, reason: "Need correction" },
            manager,
          ),
          /permission/,
        );
        await exec(
          "closing.reopen",
          { id: close.id, reason: "Correct missing income" },
          owner,
        );
        await exec(
          "income.create",
          {
            accountId: bankId,
            amount: "1",
            date: today(),
            reason: "Correction",
          },
          accountant,
        );
        assert.equal(
          await root.audit.count({
            where: { tenantId, action: "closing.reopen" },
          }),
          1,
        );
      },
    );
    await t.test(
      "cashier approval feed exposes only own requests",
      async () => {
        const data = await scoped(cashier.userId, tenantId, false, (tx) =>
          loadFinance(tx, cashier, "approvals", {}),
        );
        assert.ok(
          data.approvals.every((a) => a.requestedBy === cashier.userId),
        );
      },
    );
    await t.test(
      "central petty cash grants, branch attribution, approval, transfers and notification queue",
      async () => {
        const home = await root.branch.create({
          data: { tenantId, name: "Central home", code: "CENTRAL" },
        });
        const destination = await root.branch.create({
          data: { tenantId, name: "Expense branch", code: "ATTR" },
        });
        const configure = f({ branchId: home.id });
        configure.append("operatorIds", cashier.userId);
        await scoped(owner.userId, tenantId, false, (tx) =>
          runOperation(tx, owner, "petty.configure", configure),
        );
        const central = await root.moneyAccount.findFirstOrThrow({
          where: { tenantId, central: true },
        });
        const operator = {
          ...cashier,
          role: {
            ...cashier.role,
            permissions: [...cashier.role.permissions, "pettycash.manage"],
          },
        };
        await assert.rejects(exec("petty.open", {}, staff));
        await exec("petty.open", {}, operator);
        await exec("account.create", {
          branchId: home.id,
          name: "Funding",
          kind: "bank",
          amount: "100",
          date: today(),
          reason: "Opening",
        });
        const bank = await root.moneyAccount.findFirstOrThrow({
          where: { tenantId, name: "Funding" },
        });
        await exec("account.transfer", {
          fromId: bank.id,
          toId: central.id,
          amount: "60",
          date: today(),
          reason: "Replenishment",
        });
        const supplier = await root.supplier.findFirstOrThrow({
            where: { tenantId },
          }),
          category = await root.expenseCategory.findFirstOrThrow({
            where: { tenantId },
          });
        await exec(
          "petty.expense",
          {
            branchId: destination.id,
            supplierId: supplier.id,
            categoryId: category.id,
            billDate: today(),
            reference: "CENTRAL-EXP",
            description: "Branch supplies",
            net: "10",
            tax: "0",
          },
          operator,
        );
        const expense = await root.expense.findFirstOrThrow({
          where: { tenantId, reference: "CENTRAL-EXP" },
        });
        assert.equal(expense.centralAccountId, central.id);
        assert.equal(expense.branchId, destination.id);
        await assert.rejects(
          exec(
            "petty.pay",
            { id: expense.id, amount: "10", date: today(), reference: "P1" },
            operator,
          ),
        );
        await exec("petty.submit", { id: expense.id }, operator);
        const approval = await root.approval.findFirstOrThrow({
          where: { tenantId, targetId: expense.id },
        });
        await exec("approval.review", {
          id: approval.id,
          status: "approved",
          reason: "Checked",
        });
        await exec(
          "petty.pay",
          { id: expense.id, amount: "10", date: today(), reference: "P1" },
          operator,
        );
        assert.equal(
          (
            await root.moneyEntry.aggregate({
              where: { tenantId, accountId: central.id },
              _sum: { amount: true },
            })
          )._sum.amount?.toFixed(2),
          "50.00",
        );
        const report = await scoped(owner.userId, tenantId, false, (tx) =>
          loadReports(tx, owner, {
            branch: destination.id,
            from: today(),
            to: today(),
          }),
        );
        assert.equal(
          report.rows.find((r) => r.section === "Approved expenses by branch")
            ?.amount,
          "10.00",
        );
        const customer = await root.customer.create({
          data: {
            tenantId,
            name: "Email customer",
            email: "recipient@example.test",
          },
        });
        const key = randomUUID();
        const message = {
          branchId: home.id,
          customerId: customer.id,
          kind: "custom",
          subject: "Application update",
          body: "Please visit the branch.",
        };
        await exec("notification.queue", message, owner, key);
        await exec("notification.queue", message, owner, key);
        assert.equal(
          await root.notification.count({
            where: { tenantId, customerId: customer.id, status: "queued" },
          }),
          1,
        );
        await assert.rejects(exec("notification.queue", message, staff));
      },
    );
  } finally {
    await root.$transaction(async (tx) => {
      await cleanupFinance(tx, tenantId);
      await tx.paymentAdjustment.deleteMany({ where: { tenantId } });
      await tx.allocation.deleteMany({ where: { tenantId } });
      await tx.receipt.deleteMany({ where: { tenantId } });
      await tx.bill.deleteMany({ where: { tenantId } });
      await tx.operation.deleteMany({ where: { tenantId } });
      await tx.asset.deleteMany({ where: { tenantId } });
      await tx.customer.updateMany({
        where: { tenantId },
        data: { companyId: null },
      });
      await tx.applicant.deleteMany({ where: { tenantId } });
      await tx.customer.deleteMany({ where: { tenantId } });
      await tx.documentSequence.deleteMany({ where: { tenantId } });
      await tx.audit.deleteMany({ where: { tenantId } });
      await tx.membership.deleteMany({ where: { tenantId } });
      await tx.role.deleteMany({ where: { tenantId } });
      await tx.branch.deleteMany({ where: { tenantId } });
      await tx.tenant.delete({ where: { id: tenantId } });
      await tx.plan.delete({ where: { id: tenant.planId } });
      await tx.user.deleteMany({ where: { id: { in: users } } });
    });
    await root.$disconnect();
    await db.$disconnect();
  }
});
