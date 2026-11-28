import type { Prisma } from "@prisma/client";
export async function cleanupFinance(
  tx: Prisma.TransactionClient,
  tenantId: string,
) {
  await tx.notification.deleteMany({ where: { tenantId } });
  await tx.creditTransfer.deleteMany({ where: { tenantId } });
  await tx.customerDocument.deleteMany({ where: { tenantId } });
  await tx.employee.deleteMany({ where: { tenantId } });
  await tx.approval.deleteMany({ where: { tenantId } });
  await tx.dailyClosing.deleteMany({ where: { tenantId } });
  await tx.moneyEntry.deleteMany({ where: { tenantId } });
  await tx.moneyTransfer.deleteMany({ where: { tenantId } });
  await tx.cashShift.deleteMany({ where: { tenantId } });
  await tx.expensePayment.deleteMany({ where: { tenantId } });
  await tx.expenseCredit.deleteMany({ where: { tenantId } });
  await tx.expenseFile.deleteMany({ where: { tenantId } });
  await tx.expense.deleteMany({ where: { tenantId } });
  await tx.expenseCategory.deleteMany({ where: { tenantId } });
  await tx.supplier.deleteMany({ where: { tenantId } });
  await tx.moneyAccount.deleteMany({ where: { tenantId } });
}
