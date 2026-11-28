import { Prisma } from "@prisma/client";
import { can } from "@/lib/permissions";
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
    const page = Math.max(
      0,
      Math.min(100000, Math.floor(Number(p.get("page"))) || 0),
    );
    const response = (rows: unknown[]) =>
      Response.json(
        p.get("paginated") === "1"
          ? { items: rows.slice(0, 50), hasMore: rows.length > 50 }
          : rows.slice(0, 50),
        { headers: { "Cache-Control": "no-store" } },
      );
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
            select: { id: true, name: true, relationship: true },
            orderBy: { name: "asc" },
          });
        },
      );
      return Response.json(rows, { headers: { "Cache-Control": "no-store" } });
    }
    if (type === "customers") {
      const rows = await tenantAccess(
        tenantId,
        "customers.view",
        false,
        async (tx, ctx) => {
          const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
          const digits = q.replace(/\D/g, "");
          const identity = q.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
          const sensitive =
            can(ctx.role, "documents.view") && identity.length > 0;
          return tx.$queryRaw<
            { id: string; name: string; kind: string }[]
          >(Prisma.sql`
          SELECT c.id,c.name,c.kind FROM "Customer" c WHERE c."tenantId"=${tenantId} AND c.active AND (
            c.name ILIKE ${pattern}
            OR (${digits.length > 0} AND regexp_replace(c.phone,'[^0-9]','','g') LIKE ${"%" + digits + "%"})
            OR (${sensitive} AND EXISTS (SELECT 1 FROM "CustomerDocument" d WHERE d."tenantId"=${tenantId} AND d."customerId"=c.id AND d.kind IN ('passport','emirates_id') AND upper(regexp_replace(d.number,'[^a-zA-Z0-9]','','g')) LIKE ${"%" + identity + "%"}))
          ) ORDER BY c.name,c.id LIMIT 51 OFFSET ${page * 50}`);
        },
      );
      return response(rows);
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
          orderBy: [{ name: "asc" }, { id: "asc" }],
          skip: page * 50,
          take: 51,
        }),
      );
      return response(
        rows.map((s) => ({
          label: s.location ? `${s.name} (${s.location})` : s.name,
          ...s,
          governmentFee: s.governmentFee.toFixed(2),
          serviceFee: s.serviceFee.toFixed(2),
          otherFee: s.otherFee.toFixed(2),
        })),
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
