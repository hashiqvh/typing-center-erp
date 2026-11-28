import { z } from "zod";
import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import { checkCustomer, permitted } from "./operation-access";
import { can } from "./permissions";
export async function saveApplicant(tx: Tx, ctx: TenantContext, f: FormData) {
  permitted(ctx, "customers.edit");
  const tenantId = ctx.tenant.id,
    customerId = z.string().min(1).parse(f.get("customerId"));
  const customer = await checkCustomer(tx, ctx, customerId);
  if (!customer.active) throw Error("Customer is archived");
  const id = String(f.get("id") || "");
  if (id)
    await tx.applicant.findFirstOrThrow({
      where: { id, tenantId, customerId },
    });
  const text = (key: string, max: number) =>
    z
      .string()
      .trim()
      .max(max)
      .parse(f.get(key) ?? "");
  let relationship = text("relationship", 100);
  if (!relationship) throw Error("Select a relationship");
  if (relationship === "other")
    relationship = z
      .string()
      .trim()
      .min(1, "Specify the relationship")
      .max(100)
      .parse(f.get("otherRelationship"));
  if (relationship === "self" && customer.kind !== "individual")
    throw Error("A company cannot be a Self applicant");
  if (relationship === "self") {
    const existing = await tx.applicant.findFirst({
      where: {
        tenantId,
        customerId,
        relationship: "self",
        active: true,
        ...(id ? { id: { not: id } } : {}),
      },
      orderBy: { createdAt: "asc" },
    });
    if (existing) {
      if (!id) return existing;
      throw Error("This customer already has a Self applicant");
    }
  }
  const data = {
    name: z.string().trim().min(1).max(150).parse(f.get("name")),
    relationship,
    phone: text("phone", 50),
    details: text("details", 2000),
    ...(can(ctx.role, "documents.view")
      ? { passport: text("passport", 100), emiratesId: text("emiratesId", 100) }
      : {}),
    active: f.get("active") !== "false",
  };
  if (
    !can(ctx.role, "documents.view") &&
    (f.get("passport") || f.get("emiratesId"))
  )
    throw Error("Identity document access is required");
  return id
    ? tx.applicant.update({ where: { id }, data })
    : tx.applicant.create({ data: { ...data, tenantId, customerId } });
}
export async function selfApplicant(
  tx: Tx,
  ctx: TenantContext,
  customerId: string,
) {
  const customer = await checkCustomer(tx, ctx, customerId);
  if (customer.kind !== "individual")
    throw Error("Select a person as the applicant for a company");
  const existing = await tx.applicant.findFirst({
    where: {
      tenantId: ctx.tenant.id,
      customerId,
      relationship: "self",
      active: true,
    },
    orderBy: { createdAt: "asc" },
  });
  return (
    existing ??
    tx.applicant.create({
      data: {
        tenantId: ctx.tenant.id,
        customerId,
        name: customer.name,
        relationship: "self",
        phone: customer.phone,
      },
    })
  );
}
