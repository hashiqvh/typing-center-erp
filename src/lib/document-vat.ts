import { z } from "zod";
import { inputLine, type LineInput } from "./billing";
import { catalogLines } from "./catalog-lines";
import type { PackageItem } from "./service-packages";
import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { can } from "./permissions";
export async function documentVatLines(
  tx: Tx,
  ctx: TenantContext,
  raw: unknown,
): Promise<LineInput[]> {
  const lines = z.array(inputLine).min(1).max(200).parse(raw);
  const services = await tx.service.findMany({
    where: {
      tenantId: ctx.tenant.id,
      id: { in: lines.flatMap((l) => (l.serviceId ? [l.serviceId] : [])) },
    },
  });
  return lines.map((line) => {
    if (!ctx.tenant.vatEnabled)
      return { ...line, taxTreatment: "outside", taxInclusive: true };
    if (line.serviceId) {
      const service = services.find((s) => s.id === line.serviceId);
      if (!service) throw Error("Service not found");
      const expected = catalogLines({
        ...service,
        governmentFee: service.governmentFee.toFixed(2),
        serviceFee: service.serviceFee.toFixed(2),
        otherFee: service.otherFee.toFixed(2),
        packageItems: service.packageItems as PackageItem[],
      }).find((l) => l.component === line.component);
      if (!expected) throw Error("Service item not found");
      return {
        ...line,
        taxTreatment: expected.taxTreatment,
        taxInclusive: true,
      };
    }
    return {
      ...line,
      taxTreatment: can(ctx.role, "settings.manage")
        ? line.taxTreatment
        : "standard",
      taxInclusive: line.taxInclusive,
    };
  });
}
