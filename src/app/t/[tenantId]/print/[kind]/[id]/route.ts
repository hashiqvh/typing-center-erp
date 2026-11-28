import { loadPrintDocument } from "@/lib/print-document";
import { snapshot } from "@/lib/ledger";
import { tenantAccess, rateLimit } from "@/lib/auth";
import { checkBill, checkBranch } from "@/lib/operation-access";
import {
  renderPdf,
  type PrintDocument,
  type DocumentSnapshot,
} from "@/lib/pdf";
import type { BillLine } from "@/lib/billing";
export const runtime = "nodejs";
export async function GET(
  request: Request,
  {
    params,
  }: { params: Promise<{ tenantId: string; kind: string; id: string }> },
) {
  try {
    const { tenantId, kind, id } = await params;
    if (!["bill", "receipt", "adjustment"].includes(kind))
      return new Response("Not found", { status: 404 });
    const doc = await tenantAccess(
      tenantId,
      kind === "bill" ? "dashboard.view" : "payments.view",
      false,
      async (tx, ctx): Promise<PrintDocument> => {
        await rateLimit(`pdf:${ctx.userId}`, 120);
        return loadPrintDocument(tx, ctx, kind, id);
      },
    );
    const pdf = await renderPdf(doc);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${new URL(request.url).searchParams.get("preview") === "1" ? "inline" : "attachment"}; filename="${doc.number}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof Error && e.message === "PDF_BUSY")
      return new Response(
        "Another PDF is being prepared. Please try again shortly.",
        { status: 503, headers: { "Retry-After": "3" } },
      );
    console.error(
      "Document generation failed",
      e instanceof Error ? e.message : "Unknown error",
    );
    return new Response("Document unavailable or access denied.", {
      status: 404,
    });
  }
}
