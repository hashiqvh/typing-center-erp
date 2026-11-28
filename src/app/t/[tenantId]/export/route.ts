import { tenantAccess } from "@/lib/auth";
import { audit } from "@/lib/db";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ tenantId: string }> },
) {
  try {
    const { tenantId } = await params;
    const data = await tenantAccess(
      tenantId,
      "data.export",
      false,
      async (tx, ctx) => {
        const { logo, ...tenant } = ctx.tenant;
        await audit(
          tx,
          ctx.userId,
          tenantId,
          "data.export",
          "Exported workspace configuration",
        );
        return {
          tenant: {
            ...tenant,
            logo: logo ? Buffer.from(logo).toString("base64") : null,
          },
          branches: await tx.branch.findMany({
            where: {
              tenantId,
              ...(!ctx.role.owner ? { id: { in: ctx.member.branchIds } } : {}),
            },
          }),
          ...(ctx.role.owner
            ? {
                roles: await tx.role.findMany({ where: { tenantId } }),
                members: await tx.membership.findMany({
                  where: { tenantId },
                  select: {
                    roleId: true,
                    branchIds: true,
                    active: true,
                    user: { select: { name: true, email: true } },
                  },
                }),
              }
            : {}),
        };
      },
    );
    return Response.json(
      JSON.parse(
        JSON.stringify(data, (_, v) =>
          typeof v === "bigint" ? v.toString() : v,
        ),
      ),
      {
        headers: {
          "Content-Disposition":
            'attachment; filename="workspace-configuration.json"',
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch {
    return new Response("Access denied", { status: 403 });
  }
}
