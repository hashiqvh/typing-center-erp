import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Tx } from "./db";
import { audit } from "./db";
import type { TenantContext } from "./auth";
import { can, type Permission } from "./permissions";
import { permitted, checkBranch } from "./operation-access";
import { amountSchema, decimal } from "./billing";
import { nextNumber, json } from "./ledger";
import {
  account,
  accountBalance,
  businessDate,
  today,
  openPeriod,
  postMoney,
  expenseDue,
} from "./finance-ledger";
import { putObject, fileType } from "./storage";
import { digest } from "./crypto";
export const financePermissions: Record<string, Permission> = {
  "supplier.save": "finance.manage",
  "category.save": "finance.manage",
  "expense.save": "finance.manage",
  "expense.submit": "finance.manage",
  "expense.upload": "finance.manage",
  "expense.pay": "finance.manage",
  "expense.reverse": "finance.manage",
  "expense.credit": "finance.manage",
  "account.create": "finance.manage",
  "account.transfer": "finance.manage",
  "transfer.reverse": "finance.manage",
  "income.create": "finance.manage",
  "income.reverse": "finance.manage",
  "shift.open": "closing.manage",
  "shift.submit": "closing.manage",
  "closing.submit": "closing.approve",
  "closing.reopen": "closing.reopen",
  "approval.review": "approvals.view",
};
const str = (f: FormData, k: string, min = 0, max = 1000) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .parse(f.get(k) ?? "");
const id = (f: FormData, k = "id") => str(f, k, 1, 100);
const amt = (f: FormData, k = "amount") =>
  amountSchema.parse(String(f.get(k) ?? "0"));
const date = (f: FormData, k = "date") => businessDate(str(f, k, 1, 10));
const positive = (value: string) => {
  if (decimal(value).lte(0))
    throw new Error("Amount must be greater than zero");
  return value;
};
export const approvalPermission = (kind: string): Permission =>
  kind === "expense" || kind === "expense.credit"
    ? "expenses.approve"
    : kind === "shift" || kind === "closing"
      ? "closing.approve"
      : "refunds.approve";
export async function requestApproval(
  tx: Tx,
  ctx: TenantContext,
  kind: string,
  targetId: string,
  branchId: string,
  payload: unknown,
) {
  await checkBranch(tx, ctx, branchId);
  const a = await tx.approval.create({
    data: {
      tenantId: ctx.tenant.id,
      branchId,
      kind,
      targetId,
      payload: json(payload),
      requestedBy: ctx.userId,
    },
  });
  return {
    success:
      "Submitted for approval. No financial correction has been posted yet.",
    link: `/t/${ctx.tenant.id}/approvals?id=${a.id}`,
  };
}
async function expense(tx: Tx, ctx: TenantContext, id: string) {
  const e = await tx.expense.findUniqueOrThrow({
    where: { tenantId_id: { tenantId: ctx.tenant.id, id } },
  });
  await checkBranch(tx, ctx, e.branchId);
  return e;
}
export async function runFinance(
  tx: Tx,
  ctx: TenantContext,
  op: string,
  f: FormData,
  file: { bytes: Buffer; name: string } | undefined,
  execute: (
    op: string,
    f: FormData,
  ) => Promise<{ success: string; link?: string }>,
) {
  const tenantId = ctx.tenant.id;
  let target = "";
  let success = "Changes saved.";
  const link = (section: string, id: string) => ({
    success,
    link: `/t/${tenantId}/${section}?id=${id}`,
  });
  if (op === "supplier.save") {
    const fields = {
      name: str(f, "name", 1, 150),
      email: str(f, "email", 0, 150),
      phone: str(f, "phone", 0, 50),
      address: str(f, "address"),
      taxNumber: str(f, "taxNumber", 0, 15),
      notes: str(f, "notes"),
      active: f.get("active") !== "false",
    };
    if (fields.taxNumber && !/^\d{15}$/.test(fields.taxNumber))
      throw new Error("TRN must contain 15 digits");
    const s = str(f, "id")
      ? await tx.supplier.update({
          where: { tenantId_id: { tenantId, id: id(f) } },
          data: fields,
        })
      : await tx.supplier.create({ data: { tenantId, ...fields } });
    target = s.id;
  } else if (op === "category.save") {
    target = (
      await tx.expenseCategory.create({
        data: { tenantId, name: str(f, "name", 1, 100) },
      })
    ).id;
  } else if (op === "expense.save") {
    const branchId = id(f, "branchId"),
      supplierId = id(f, "supplierId"),
      categoryId = id(f, "categoryId"),
      billDate = date(f, "billDate");
    await openPeriod(tx, ctx, branchId, billDate);
    await tx.supplier.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: supplierId }, active: true },
    });
    await tx.expenseCategory.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: categoryId }, active: true },
    });
    const jobId = str(f, "jobId") || null;
    if (jobId) {
      permitted(ctx, "costs.view");
      await tx.job.findFirstOrThrow({
        where: { tenantId, id: jobId, branchId },
      });
    }
    const net = amt(f, "net"),
      tax = amt(f, "tax"),
      total = positive(decimal(net).plus(tax).toFixed(2));
    const dueDate = str(f, "dueDate") || null;
    if (
      dueDate &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
        !Number.isFinite(Date.parse(dueDate)) ||
        dueDate < billDate)
    )
      throw new Error("Due date must be on or after bill date");
    const fields = {
      branchId,
      supplierId,
      categoryId,
      jobId,
      net,
      tax,
      total,
      billDate,
      dueDate,
      reference: str(f, "reference", 1, 150),
      description: str(f, "description", 1, 1000),
      status: "draft",
    };
    if (str(f, "id")) {
      const e = await expense(tx, ctx, id(f));
      if (!["draft", "rejected"].includes(e.status))
        throw new Error("Only drafts or rejected expenses can be edited");
      target = e.id;
      await tx.expense.update({ where: { id: e.id }, data: fields });
    } else
      target = (
        await tx.expense.create({
          data: {
            tenantId,
            ...fields,
            createdBy: ctx.userId,
            number: await nextNumber(tx, ctx, branchId, "expense"),
          },
        })
      ).id;
    return link("expenses", target);
  } else if (op === "expense.submit") {
    const e = await expense(tx, ctx, id(f));
    if (!["draft", "rejected"].includes(e.status))
      throw new Error("Expense is already submitted or approved");
    await openPeriod(tx, ctx, e.branchId, e.billDate);
    await tx.expense.update({
      where: { id: e.id },
      data: { status: "submitted" },
    });
    return requestApproval(tx, ctx, "expense", e.id, e.branchId, {
      number: e.number,
      description: e.description,
      total: e.total.toFixed(2),
      createdBy: e.createdBy,
    });
  } else if (op === "expense.upload") {
    const e = await expense(tx, ctx, id(f));
    permitted(ctx, "documents.view");
    if (!["draft", "rejected"].includes(e.status))
      throw new Error("Attach documents before submitting");
    if (!file || !file.bytes.length || file.bytes.length > 5 * 1024 * 1024)
      throw new Error("Choose a PDF or image up to 5 MB");
    const mime = fileType(file.bytes),
      storageKey = `${tenantId}/expense/${id(f, "requestKey")}/${digest(file.bytes.toString("base64"))}`;
    await tx.expenseFile.create({
      data: {
        tenantId,
        expenseId: e.id,
        name: file.name.replace(/[\r\n/\\]/g, "_").slice(0, 150),
        mime,
        size: file.bytes.length,
        storageKey,
      },
    });
    await putObject(storageKey, file.bytes, mime);
    target = e.id;
  } else if (op === "expense.pay") {
    const e = await expense(tx, ctx, id(f));
    if (e.status !== "approved")
      throw new Error("Approve the expense before payment");
    const a = await account(tx, ctx, id(f, "accountId")),
      amount = positive(amt(f)),
      d = date(f);
    if (
      a.branchId !== e.branchId &&
      !(a.central && e.centralAccountId === a.id)
    )
      throw new Error("Account must match expense branch");
    if (decimal(amount).gt(await expenseDue(tx, tenantId, e.id)))
      throw new Error("Payment exceeds outstanding expense balance");
    const p = await tx.expensePayment.create({
      data: {
        tenantId,
        branchId: e.branchId,
        expenseId: e.id,
        accountId: a.id,
        amount,
        date: d,
        reference: str(f, "reference", 1, 150),
        reason: "Supplier payment",
        createdBy: ctx.userId,
      },
    });
    await postMoney(tx, ctx, {
      accountId: a.id,
      amount: decimal(amount).negated().toFixed(2),
      date: d,
      sourceType: "expensePayment",
      sourceId: p.id,
      reason: `Payment for ${e.number}`,
    });
    target = p.id;
  } else if (op === "expense.reverse") {
    const p = await tx.expensePayment.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: id(f) } },
    });
    await checkBranch(tx, ctx, p.branchId);
    if (
      p.amount.lte(0) ||
      (await tx.expensePayment.count({ where: { tenantId, reversedId: p.id } }))
    )
      throw new Error("Payment is already reversed");
    const d = date(f),
      reason = str(f, "reason", 1);
    const r = await tx.expensePayment.create({
      data: {
        tenantId,
        branchId: p.branchId,
        expenseId: p.expenseId,
        accountId: p.accountId,
        amount: p.amount.negated(),
        date: d,
        reference: `REV-${p.id}`,
        reason,
        reversedId: p.id,
        createdBy: ctx.userId,
      },
    });
    await postMoney(tx, ctx, {
      accountId: p.accountId,
      amount: p.amount.toFixed(2),
      date: d,
      sourceType: "expensePayment",
      sourceId: r.id,
      reason,
    });
    target = r.id;
  } else if (op === "expense.credit") {
    const e = await expense(tx, ctx, id(f));
    if (e.status !== "approved") throw new Error("Choose an approved expense");
    return requestApproval(tx, ctx, op, e.id, e.branchId, {
      net: amt(f, "net"),
      tax: amt(f, "tax"),
      date: date(f),
      reason: str(f, "reason", 1),
    });
  } else if (op === "account.create") {
    const branchId = id(f, "branchId"),
      d = date(f),
      amount = amt(f);
    await openPeriod(tx, ctx, branchId, d);
    const a = await tx.moneyAccount.create({
      data: {
        tenantId,
        branchId,
        name: str(f, "name", 1, 100),
        kind: z.enum(["cash", "bank", "card"]).parse(f.get("kind")),
      },
    });
    if (decimal(amount).gt(0))
      await postMoney(tx, ctx, {
        accountId: a.id,
        amount,
        date: d,
        sourceType: "opening",
        sourceId: a.id,
        reason: str(f, "reason", 1),
      });
    target = a.id;
  } else if (op === "account.transfer" || op === "transfer.reverse") {
    let fromId = id(f, op === "account.transfer" ? "fromId" : "id"),
      toId = str(f, "toId"),
      amount = amt(f),
      reversedId: string | undefined;
    if (op === "transfer.reverse") {
      const previous = await tx.moneyTransfer.findUniqueOrThrow({
        where: { tenantId_id: { tenantId, id: fromId } },
      });
      if (
        previous.reversedId ||
        (await tx.moneyTransfer.count({
          where: { tenantId, reversedId: previous.id },
        }))
      )
        throw new Error("Transfer is already reversed");
      fromId = previous.toId;
      toId = previous.fromId;
      amount = previous.amount.toFixed(2);
      reversedId = previous.id;
    }
    positive(amount);
    if (fromId === toId) throw new Error("Choose different accounts");
    await account(tx, ctx, fromId);
    await account(tx, ctx, toId);
    const d = date(f),
      reason = str(f, "reason", 1);
    const transfer = await tx.moneyTransfer.create({
      data: {
        tenantId,
        fromId,
        toId,
        amount,
        date: d,
        reason,
        reversedId,
        createdBy: ctx.userId,
      },
    });
    for (const [accountId, sign] of [
      [fromId, -1],
      [toId, 1],
    ] as const)
      await postMoney(tx, ctx, {
        accountId,
        amount: decimal(amount).mul(sign).toFixed(2),
        date: d,
        sourceType: "transfer",
        sourceId: transfer.id,
        reason,
      });
    target = transfer.id;
  } else if (op === "income.create") {
    const a = await account(tx, ctx, id(f, "accountId"));
    target = randomUUID();
    await postMoney(tx, ctx, {
      accountId: a.id,
      amount: positive(amt(f)),
      date: date(f),
      sourceType: "income",
      sourceId: target,
      reason: str(f, "reason", 1),
    });
  } else if (op === "income.reverse") {
    const e = await tx.moneyEntry.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: id(f) }, sourceType: "income" },
    });
    await checkBranch(tx, ctx, e.branchId);
    if (
      await tx.moneyEntry.count({
        where: { tenantId, sourceType: "incomeReversal", sourceId: e.id },
      })
    )
      throw new Error("Income already reversed");
    await postMoney(tx, ctx, {
      accountId: e.accountId,
      amount: e.amount.negated().toFixed(2),
      date: date(f),
      sourceType: "incomeReversal",
      sourceId: e.id,
      reason: str(f, "reason", 1),
    });
    target = e.id;
  } else if (op === "shift.open") {
    const a = await account(tx, ctx, id(f, "accountId"));
    if (a.kind !== "cash") throw new Error("Choose a cash drawer");
    await openPeriod(tx, ctx, a.branchId, today());
    const opening = await accountBalance(tx, tenantId, a.id);
    target = (
      await tx.cashShift.create({
        data: {
          tenantId,
          branchId: a.branchId,
          accountId: a.id,
          cashierId: ctx.userId,
          date: today(),
          opening,
        },
      })
    ).id;
  } else if (op === "shift.submit") {
    const shift = await tx.cashShift.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: id(f) } },
    });
    await checkBranch(tx, ctx, shift.branchId);
    if (
      shift.cashierId !== ctx.userId ||
      !["open", "rejected"].includes(shift.status)
    )
      throw new Error("Only your open or rejected shift can be counted");
    const movements = await tx.moneyEntry.aggregate({
      where: { tenantId, shiftId: shift.id },
      _sum: { amount: true },
    });
    const expected = decimal(shift.opening).plus(movements._sum.amount ?? 0),
      counted = amt(f, "counted"),
      discrepancy = decimal(counted).minus(expected),
      reason = str(f, "reason", discrepancy.isZero() ? 0 : 1);
    await tx.cashShift.update({
      where: { id: shift.id },
      data: { status: "submitted", expected, counted, discrepancy, reason },
    });
    return requestApproval(tx, ctx, "shift", shift.id, shift.branchId, {
      expected: expected.toFixed(2),
      counted,
      discrepancy: discrepancy.toFixed(2),
      reason,
    });
  } else if (op === "closing.submit") {
    const branchId = id(f, "branchId"),
      d = date(f);
    await openPeriod(tx, ctx, branchId, d);
    if (
      await tx.cashShift.count({
        where: {
          tenantId,
          branchId,
          date: { lte: d },
          status: { not: "approved" },
        },
      })
    )
      throw new Error("Count and approve all shifts through this date first");
    if (
      await tx.expense.count({
        where: {
          tenantId,
          branchId,
          billDate: { lte: d },
          status: { in: ["draft", "submitted", "rejected"] },
        },
      })
    )
      throw new Error("Resolve unapproved expenses through this date first");
    const accounts = await tx.moneyAccount.findMany({
      where: { tenantId, branchId },
    });
    const balances = await Promise.all(
      accounts.map(async (a) => ({
        id: a.id,
        name: a.name,
        kind: a.kind,
        balance: (await accountBalance(tx, tenantId, a.id, d)).toFixed(2),
      })),
    );
    const movements = await tx.moneyEntry.groupBy({
      by: ["sourceType"],
      where: { tenantId, branchId, date: d },
      _sum: { amount: true },
    });
    const shifts = await tx.cashShift.findMany({
      where: { tenantId, branchId, date: d },
    });
    const snap = json({
      balances,
      movements,
      shifts: shifts.map((s) => ({
        id: s.id,
        cashierId: s.cashierId,
        expected: s.expected,
        counted: s.counted,
        discrepancy: s.discrepancy,
        reason: s.reason,
      })),
    });
    const c = await tx.dailyClosing.create({
      data: {
        tenantId,
        branchId,
        date: d,
        createdBy: ctx.userId,
        snapshot: snap,
        reason: str(f, "reason"),
      },
    });
    return requestApproval(tx, ctx, "closing", c.id, branchId, snap);
  } else if (op === "closing.reopen") {
    const c = await tx.dailyClosing.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: id(f) } },
    });
    await checkBranch(tx, ctx, c.branchId);
    if (c.status !== "approved")
      throw new Error("Only an approved closing can be reopened");
    if (
      await tx.dailyClosing.count({
        where: {
          tenantId,
          branchId: c.branchId,
          date: { gt: c.date },
          status: { in: ["approved", "submitted"] },
        },
      })
    )
      throw new Error("Reopen later closings first");
    const reason = str(f, "reason", 1);
    await tx.dailyClosing.update({
      where: { id: c.id },
      data: { status: "reopened", reason },
    });
    target = c.id;
  } else if (op === "approval.review") {
    const a = await tx.approval.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: id(f) } },
    });
    await checkBranch(tx, ctx, a.branchId);
    permitted(ctx, approvalPermission(a.kind));
    if (a.status !== "submitted")
      throw new Error("This request is already reviewed");
    const status = z.enum(["approved", "rejected"]).parse(f.get("status")),
      reason = str(f, "reason", 1);
    const payload = a.payload as Record<string, string>;
    const self =
      a.requestedBy === ctx.userId ||
      (a.kind === "expense" && payload.createdBy === ctx.userId);
    if (self && a.kind === "receipt.refund")
      throw new Error("Refunds require a different approver");
    if (self && (!ctx.role.owner || f.get("ownerOverride") !== "on"))
      throw new Error(
        "Self-approval requires an explicit owner override and reason",
      );
    let result: { success: string; link?: string } = {
      success: `Request ${status}.`,
    };
    if (a.kind === "expense") {
      const e = await expense(tx, ctx, a.targetId);
      if (e.status !== "submitted")
        throw new Error("Expense is no longer submitted");
      await openPeriod(tx, ctx, e.branchId, e.billDate);
      const supplier = await tx.supplier.findUniqueOrThrow({
        where: { tenantId_id: { tenantId, id: e.supplierId } },
      });
      await tx.expense.update({
        where: { id: e.id },
        data: {
          status,
          snapshot: json({
            supplier,
            approvedBy: ctx.userId,
            approvedAt: new Date(),
          }),
        },
      });
    } else if (a.kind === "shift") {
      const s = await tx.cashShift.findUniqueOrThrow({
        where: {
          tenantId_id: { tenantId, id: a.targetId },
          status: "submitted",
        },
      });
      await tx.cashShift.update({ where: { id: s.id }, data: { status } });
    } else if (a.kind === "closing") {
      await tx.dailyClosing.update({
        where: {
          tenantId_id: { tenantId, id: a.targetId },
          status: "submitted",
        },
        data: { status },
      });
    } else if (status === "approved" && a.kind === "expense.credit") {
      const e = await expense(tx, ctx, a.targetId);
      await openPeriod(tx, ctx, e.branchId, payload.date);
      const net = decimal(payload.net),
        tax = decimal(payload.tax),
        total = net.plus(tax);
      positive(total.toFixed(2));
      const prior = await tx.expenseCredit.aggregate({
        where: { tenantId, expenseId: e.id },
        _sum: { net: true, tax: true },
      });
      if (
        net.gt(decimal(e.net).minus(prior._sum.net ?? 0)) ||
        tax.gt(decimal(e.tax).minus(prior._sum.tax ?? 0)) ||
        total.gt(await expenseDue(tx, tenantId, e.id))
      )
        throw new Error(
          "Credit exceeds uncredited amounts or unpaid balance. Reverse an incorrect payment first.",
        );
      await tx.expenseCredit.create({
        data: {
          tenantId,
          branchId: e.branchId,
          expenseId: e.id,
          net,
          tax,
          total,
          date: payload.date,
          reason: payload.reason,
          createdBy: ctx.userId,
        },
      });
    } else if (status === "approved") {
      const approved = new FormData();
      for (const [k, v] of Object.entries(payload)) approved.set(k, v);
      approved.set("approvalId", a.id);
      approved.set("id", a.targetId);
      approved.set("requestKey", randomUUID());
      result = await execute(a.kind, approved);
    }
    await tx.approval.update({
      where: { id: a.id },
      data: {
        status,
        reviewedBy: ctx.userId,
        reviewedAt: new Date(),
        reason,
        result: json(result),
      },
    });
    await audit(
      tx,
      ctx.userId,
      tenantId,
      self ? "approval.owner_override" : "approval.reviewed",
      JSON.stringify({ approvalId: a.id, kind: a.kind, status, reason }),
    );
    return result;
  } else throw new Error("Unknown finance action");

  return { success, target };
}
