import { tenantAccess } from "@/lib/auth";
import { checkBranch, checkCustomer } from "@/lib/operation-access";
import { decimal } from "@/lib/billing";
export async function GET(
  req: Request,
  { params }: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await params;
    const p = new URL(req.url).searchParams;
    const type = p.get("type");
    const q = (p.get("q") ?? "").slice(0, 150);
    if (type === "applicants") {
      const rows = await tenantAccess(
        tenantId,
        "customers.view",
        false,
        async (tx, ctx) => {
          const customerId = p.get("customerId") ?? "";
          await checkCustomer(tx, ctx, customerId);
          return tx.applicant.findMany({
            where: { tenantId, customerId, active: true },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
          });
        },
      );
      return Response.json(rows, { headers: { "Cache-Control": "no-store" } });
    }
    if (type === "customers") {
      const rows = await tenantAccess(tenantId, "customers.view", false, (tx) =>
        tx.customer.findMany({
          where: {
            tenantId,
            active: true,
            name: { contains: q, mode: "insensitive" },
          },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
          take: 50,
        }),
      );
      return Response.json(rows, { headers: { "Cache-Control": "no-store" } });
    }
    if (type === "services") {
      const rows = await tenantAccess(tenantId, "services.view", false, (tx) =>
        tx.service.findMany({
          where: {
            tenantId,
            active: true,
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { location: { contains: q, mode: "insensitive" } },
            ],
          },
          select: {
            id: true,
            name: true,
            location: true,
            arabicName: true,
            kind: true,
            packageItems: true,
            governmentFee: true,
            serviceFee: true,
            otherFee: true,
            governmentTax: true,
            serviceTax: true,
            otherTax: true,
          },
          orderBy: { name: "asc" },
          take: 50,
        }),
      );
      return Response.json(
        rows.map((s) => ({
          ...s,
          governmentFee: s.governmentFee.toFixed(2),
          serviceFee: s.serviceFee.toFixed(2),
          otherFee: s.otherFee.toFixed(2),
        })),
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (type === "invoices") {
      const rows = await tenantAccess(
        tenantId,
        "payments.view",
        false,
        async (tx, ctx) => {
          const customerId = p.get("customerId") ?? "",
            branchId = p.get("branchId") ?? "";
          await checkCustomer(tx, ctx, customerId);
          await checkBranch(tx, ctx, branchId);
          const invoices = await tx.bill.findMany({
            where: {
              tenantId,
              customerId,
              branchId,
              kind: "invoice",
              status: "issued",
            },
            select: {
              id: true,
              number: true,
              customerId: true,
              branchId: true,
              total: true,
            },
            orderBy: { createdAt: "asc" },
          });
          const ids = invoices.map((i) => i.id);
          const paid = await tx.allocation.groupBy({
            by: ["invoiceId"],
            where: { tenantId, invoiceId: { in: ids } },
            _sum: { amount: true },
          });
          const credited = await tx.bill.groupBy({
            by: ["parentId"],
            where: {
              tenantId,
              parentId: { in: ids },
              kind: "credit",
              status: "issued",
            },
            _sum: { total: true },
          });
          return invoices
            .map(({ total, ...i }) => ({
              ...i,
              due: decimal(total)
                .minus(paid.find((a) => a.invoiceId === i.id)?._sum.amount ?? 0)
                .minus(
                  credited.find((c) => c.parentId === i.id)?._sum.total ?? 0,
                )
                .toFixed(2),
            }))
            .filter((i) => Number(i.due) > 0);
        },
      );
      return Response.json(rows, { headers: { "Cache-Control": "no-store" } });
    }
    return new Response("Not found", { status: 404 });
  } catch {
    return new Response("Access denied", { status: 403 });
  }
}
