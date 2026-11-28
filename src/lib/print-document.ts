import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { snapshot, due } from "./ledger";
import { checkBill, checkBranch, permitted } from "./operation-access";
import type { PrintDocument, DocumentSnapshot } from "./pdf";
import type { BillLine } from "./billing";
export async function loadPrintDocument(
  tx: Tx,
  ctx: TenantContext,
  kind: string,
  id: string,
): Promise<PrintDocument> {
  const tenantId = ctx.tenant.id;
  if (kind !== "bill") permitted(ctx, "payments.view");
  if (kind === "bill") {
    const b = await checkBill(tx, ctx, id);
    const draft = b.status === "draft";
    if (!draft && (!b.number || !b.snapshot || !b.issuedAt))
      throw new Error("Document unavailable");
    const applicant = b.applicantRecordId
      ? await tx.applicant.findUnique({
          where: { tenantId_id: { tenantId, id: b.applicantRecordId } },
          select: { name: true, relationship: true },
        })
      : null;
    const paymentSummary =
      b.kind === "invoice" && !draft
        ? {
            outstanding: (await due(tx, tenantId, b.id)).toFixed(2),
            paid:
              (
                await tx.allocation.aggregate({
                  where: { tenantId, invoiceId: b.id },
                  _sum: { amount: true },
                })
              )._sum.amount?.toFixed(2) ?? "0.00",
          }
        : undefined;
    const currentSnapshot = draft
      ? {
          ...(await snapshot(tx, ctx, b.branchId, b.customerId)),
          ...(applicant ? { applicant } : {}),
          ...(b.bankDetails ? { bank: b.bankDetails } : {}),
        }
      : b.snapshot;
    const original = b.parentId
      ? await tx.bill.findUnique({
          where: { tenantId_id: { tenantId, id: b.parentId } },
          select: { number: true },
        })
      : null;
    return {
      paymentSummary,
      kind: b.kind,
      draft,
      number: b.number ?? "DRAFT",
      date:
        b.pricePolicy === "service_only"
          ? b.supplyAt
          : (b.issuedAt ?? b.updatedAt),
      supplyAt: b.supplyAt,
      dueAt: b.dueAt,
      lines: b.lines as BillLine[],
      subtotal: b.subtotal.toFixed(2),
      discount: b.discount.toFixed(2),
      overallDiscount: b.overallDiscount.toFixed(2),
      tax: b.tax.toFixed(2),
      total: b.total.toFixed(2),
      terms: b.terms,
      reason: b.reason,
      original: original?.number ?? undefined,
      snapshot: currentSnapshot as DocumentSnapshot,
    };
  }
  if (kind === "receipt") {
    const r = await tx.receipt.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id } },
    });
    await checkBranch(tx, ctx, r.branchId);
    return {
      kind: "receipt",
      number: r.number,
      date: r.paidAt,
      total: r.amount.toFixed(2),
      snapshot: r.snapshot as DocumentSnapshot,
    };
  }
  const a = await tx.paymentAdjustment.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id } },
  });
  const r = await tx.receipt.findUniqueOrThrow({
    where: { tenantId_id: { tenantId, id: a.receiptId } },
  });
  await checkBranch(tx, ctx, r.branchId);
  return {
    kind: a.kind,
    number: a.number,
    date: a.createdAt,
    total: a.amount.toFixed(2),
    reason: a.reason,
    original: r.number,
    snapshot: a.snapshot as DocumentSnapshot,
  };
}
