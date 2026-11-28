import { tenantAccess } from "@/lib/auth";
import { checkJob } from "@/lib/operation-access";
import { getObject } from "@/lib/storage";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ tenantId: string; id: string }> },
) {
  try {
    const { tenantId, id } = await params;
    const asset = await tenantAccess(
      tenantId,
      "documents.view",
      false,
      async (tx, ctx) => {
        const asset = await tx.asset.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id } },
        });
        if (asset.jobId) await checkJob(tx, ctx, asset.jobId);
        return asset;
      },
    );
    const bytes = await getObject(asset.storageKey);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": asset.mime,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(asset.name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
