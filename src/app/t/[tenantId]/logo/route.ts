import { tenantAccess } from "@/lib/auth";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await params;
    return await tenantAccess(
      tenantId,
      "dashboard.view",
      false,
      async (_, ctx) =>
        ctx.tenant.logo
          ? new Response(new Uint8Array(ctx.tenant.logo), {
              headers: {
                "Content-Type": ctx.tenant.logoType ?? "image/png",
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
              },
            })
          : new Response(null, { status: 404 }),
    );
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
