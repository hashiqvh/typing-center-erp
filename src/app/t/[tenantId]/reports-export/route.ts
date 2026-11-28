import { tenantAccess } from "@/lib/auth";
import { loadReports, reportsCsv } from "@/lib/reports";
export async function GET(
  req: Request,
  { params }: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await params;
    const query = Object.fromEntries(new URL(req.url).searchParams);
    const data = await tenantAccess(
      tenantId,
      "finance.view",
      false,
      (tx, ctx) => loadReports(tx, ctx, query),
    );
    return new Response(reportsCsv(data.rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="business-reports.csv"',
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new Response("Report unavailable", { status: 403 });
  }
}
