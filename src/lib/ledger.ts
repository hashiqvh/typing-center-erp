import { openPeriod, today } from "./finance-ledger";
import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { decimal, rounded } from "./billing";
import { checkBranch, checkCustomer } from "./operation-access";
import { Prisma } from "@prisma/client";
export const json = (v: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(v));
export async function nextNumber(
  tx: Tx,
  ctx: TenantContext,
  branchId: string,
  kind: string,
) {
  const branch = await checkBranch(tx, ctx, branchId);
  const prefix =
    {
      expense: "EXP",
      quote: "QUO",
      invoice: "INV",
      credit: "CN",
      receipt: "REC",
      refund: "REF",
      reversal: "REV",
    }[kind] ?? "DOC";
  const s = await tx.documentSequence.upsert({
    where: {
      tenantId_branchId_kind: { tenantId: ctx.tenant.id, branchId, kind },
    },
    create: {
      tenantId: ctx.tenant.id,
      branchId,
      kind,
      prefix: `${branch.code}-${prefix}`,
      nextValue: 2,
      used: true,
    },
    update: { nextValue: { increment: 1 }, used: true },
  });
  return `${s.prefix}-${String(s.nextValue - 1).padStart(6, "0")}`;
}
export async function snapshot(
  tx: Tx,
  ctx: TenantContext,
  branchId: string,
  customerId: string,
) {
  const branch = await checkBranch(tx, ctx, branchId);
  const customer = await checkCustomer(tx, ctx, customerId);
  return {
    seller: {
      name: ctx.tenant.name,
      arabicName: ctx.tenant.arabicName,
      address: ctx.tenant.address,
      email: ctx.tenant.email,
      phone: ctx.tenant.phone,
      taxNumber: ctx.tenant.vatEnabled ? ctx.tenant.taxNumber : "",
      footer: ctx.tenant.footer,
      color: ctx.tenant.color,
      logo: ctx.tenant.logo
        ? `data:${ctx.tenant.logoType};base64,${Buffer.from(ctx.tenant.logo).toString("base64")}`
        : null,
    },
    branch: {
      name: branch.name,
      code: branch.code,
      address: branch.address,
      phone: branch.phone,
      footer: branch.footer,
    },
    customer: {
      name: customer.name,
      arabicName: customer.arabicName,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
      taxNumber: customer.taxNumber,
    },
  };
}
export async function due(tx: Tx, tenantId: string, invoiceId: string) {
  const bill = await tx.bill.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: invoiceId } },
  });
  const credits = await tx.bill.aggregate({
    where: { tenantId, parentId: invoiceId, kind: "credit", status: "issued" },
    _sum: { total: true },
  });
  const paid = await tx.allocation.aggregate({
    where: { tenantId, invoiceId },
    _sum: { amount: true },
  });
  return decimal(bill.total)
    .minus(credits._sum.total ?? 0)
    .minus(paid._sum.amount ?? 0);
}
export async function available(
  tx: Tx,
  tenantId: string,
  receiptId: string,
  excludeApprovalId?: string,
) {
  const receipt = await tx.receipt.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: receiptId } },
  });
  const allocated = await tx.allocation.aggregate({
    where: { tenantId, receiptId },
    _sum: { amount: true },
  });
  const adjusted = await tx.paymentAdjustment.aggregate({
    where: { tenantId, receiptId },
    _sum: { amount: true },
  });
  const pending = await tx.approval.findMany({
    where: {
      tenantId,
      kind: "receipt.refund",
      targetId: receiptId,
      status: "submitted",
      ...(excludeApprovalId ? { id: { not: excludeApprovalId } } : {}),
    },
    select: { payload: true },
  });
  const reserved = pending.reduce(
    (n, a) => n.plus(String((a.payload as { amount: string }).amount)),
    decimal(0),
  );
  return decimal(receipt.amount)
    .minus(allocated._sum.amount ?? 0)
    .minus(adjusted._sum.amount ?? 0)
    .minus(reserved);
}
export async function allocate(
  tx: Tx,
  ctx: TenantContext,
  receiptId: string,
  allocations: { invoiceId: string; amount: string }[],
) {
  const tenantId = ctx.tenant.id;
  const receipt = await tx.receipt.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: receiptId } },
  });
  await checkBranch(tx, ctx, receipt.branchId);
  await openPeriod(tx, ctx, receipt.branchId, today());
  if (new Set(allocations.map((a) => a.invoiceId)).size !== allocations.length)
    throw new Error("Duplicate invoice allocation");
  let remaining = await available(tx, tenantId, receiptId);
  for (const a of allocations) {
    const amount = rounded(a.amount);
    if (amount.lte(0)) throw new Error("Allocation must be positive");
    const invoice = await tx.bill.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: a.invoiceId } },
    });
    if (
      invoice.kind !== "invoice" ||
      invoice.status !== "issued" ||
      invoice.customerId !== receipt.customerId ||
      invoice.branchId !== receipt.branchId
    )
      throw new Error("Payment and invoice must share a customer and branch");
    if (amount.gt(remaining) || amount.gt(await due(tx, tenantId, invoice.id)))
      throw new Error("Allocation exceeds available funds or invoice balance");
    await tx.allocation.create({
      data: {
        tenantId,
        receiptId,
        invoiceId: invoice.id,
        amount,
        reason: "Payment allocated",
      },
    });
    remaining = remaining.minus(amount);
  }
}
export async function releaseOverpayment(
  tx: Tx,
  ctx: TenantContext,
  invoiceId: string,
) {
  let excess = (await due(tx, ctx.tenant.id, invoiceId)).negated();
  if (excess.lte(0)) return;
  const groups = await tx.allocation.groupBy({
    by: ["receiptId"],
    where: { tenantId: ctx.tenant.id, invoiceId },
    _sum: { amount: true },
  });
  for (const g of groups) {
    if (excess.lte(0)) break;
    const held = decimal(g._sum.amount ?? 0);
    if (held.lte(0)) continue;
    const release = Prisma.Decimal.min(excess, held);
    await tx.allocation.create({
      data: {
        tenantId: ctx.tenant.id,
        invoiceId,
        receiptId: g.receiptId,
        amount: release.negated(),
        reason: "Credit note released payment to customer advance",
      },
    });
    excess = excess.minus(release);
  }
}
