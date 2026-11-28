import { tenantAccess } from "@/lib/auth";
import { checkBranch, permitted } from "@/lib/operation-access";
import { can } from "@/lib/permissions";
import { getObject } from "@/lib/storage";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ tenantId: string; id: string }> },
) {
  try {
    const { tenantId, id } = await params;
    const file = await tenantAccess(
      tenantId,
      "documents.view",
      false,
      async (tx, ctx) => {
        if (!can(ctx.role, "finance.manage")) permitted(ctx, "finance.view");
        const file = await tx.expenseFile.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id } },
        });
        const e = await tx.expense.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: file.expenseId } },
        });
        await checkBranch(tx, ctx, e.branchId);
        return file;
      },
    );
    return new Response(new Uint8Array(await getObject(file.storageKey)), {
      headers: {
        "Content-Type": file.mime,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
