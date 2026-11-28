import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { can, type Permission } from "./permissions";
export function permitted(ctx: TenantContext, p: Permission) {
  if (!can(ctx.role, p))
    throw new Error("You do not have permission for this action");
}
export function branchWhere(ctx: TenantContext) {
  return ctx.role.owner ? {} : { branchId: { in: ctx.member.branchIds } };
}
export async function checkBranch(tx: Tx, ctx: TenantContext, id: string) {
  if (!ctx.role.owner && !ctx.member.branchIds.includes(id))
    throw new Error("Branch access denied");
  return tx.branch.findUniqueOrThrow({
    where: { tenantId_id: { tenantId: ctx.tenant.id, id }, active: true },
  });
}
export async function checkCustomer(tx: Tx, ctx: TenantContext, id: string) {
  return tx.customer.findUniqueOrThrow({
    where: { tenantId_id: { tenantId: ctx.tenant.id, id } },
  });
}
export async function checkBill(tx: Tx, ctx: TenantContext, id: string) {
  const bill = await tx.bill.findUniqueOrThrow({
    where: { tenantId_id: { tenantId: ctx.tenant.id, id } },
  });
  await checkBranch(tx, ctx, bill.branchId);
  if (bill.kind === "quote") permitted(ctx, "quotes.view");
  else if (!can(ctx.role, "invoices.view")) {
    permitted(ctx, "invoices.draft");
    if (
      bill.kind !== "invoice" ||
      bill.status !== "draft" ||
      bill.createdBy !== ctx.userId
    )
      throw new Error("Invoice access denied");
  }
  return bill;
}
export async function checkJob(tx: Tx, ctx: TenantContext, id: string) {
  const job = await tx.job.findUniqueOrThrow({
    where: { tenantId_id: { tenantId: ctx.tenant.id, id } },
  });
  await checkBranch(tx, ctx, job.branchId);
  if (
    !can(ctx.role, "jobs.assign") &&
    job.assigneeId !== ctx.userId &&
    ["completed", "cancelled", "Completed", "Delivered", "Rejected"].includes(
      job.status,
    )
  )
    throw new Error("Only assigned jobs are accessible");
  return job;
}
export const jobStatuses = [
  "new",
  "awaiting_documents",
  "ready",
  "submitted",
  "in_progress",
  "completed",
  "rejected",
  "cancelled",
] as const;
export const transitions: Record<string, readonly string[]> = {
  new: ["awaiting_documents", "ready", "cancelled"],
  awaiting_documents: ["ready", "cancelled"],
  ready: ["submitted", "awaiting_documents", "cancelled"],
  submitted: ["in_progress", "rejected", "cancelled"],
  in_progress: ["completed", "rejected", "cancelled"],
  completed: [],
  rejected: ["ready", "cancelled"],
  cancelled: [],
};
