import { saveEmployeeLogin } from "./employee-login";
import { z } from "zod";
import type { Tx } from "./db";
import type { TenantContext } from "./auth";
import {
  checkBranch,
  checkCustomer,
  checkJob,
  permitted,
} from "./operation-access";
import type { Permission } from "./permissions";
export const peoplePermissions: Record<string, Permission> = {
  "customer.document": "documents.upload",
  "employee.login": "users.manage",
  "employee.save": "employees.manage",
  "employee.document": "employees.manage",
};
const text = (f: FormData, k: string, min = 0, max = 1000) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .parse(f.get(k) ?? "");
const day = (f: FormData, k: string) => {
  const v = text(f, k);
  if (!v) return null;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    throw new Error("Enter a valid date");
  return v;
};
export async function runPeople(
  tx: Tx,
  ctx: TenantContext,
  op: string,
  f: FormData,
) {
  if (op === "employee.login") return saveEmployeeLogin(tx, ctx, f);
  const tenantId = ctx.tenant.id;
  if (op === "customer.document") {
    permitted(ctx, "documents.view");
    const customerId = text(f, "customerId", 1, 100);
    const customer = await checkCustomer(tx, ctx, customerId);
    const kind = z
      .enum([
        "passport",
        "emirates_id",
        "visa",
        "trade_license",
        "establishment_card",
        "other",
      ])
      .parse(f.get("kind"));
    const visaType =
      kind === "visa"
        ? z
            .enum(["visit", "employment", "residence", "other"])
            .parse(f.get("visaType"))
        : "";
    if (
      customer.kind === "company" &&
      ["passport", "emirates_id", "visa"].includes(kind)
    )
      throw new Error(
        "Add personal documents to the linked employee, not the company",
      );
    if (
      ["passport", "emirates_id"].includes(kind) &&
      f.get("confirmDuplicate") !== "on"
    ) {
      const number = text(f, "number", 1, 100)
        .replace(/[\s-]/g, "")
        .toUpperCase();
      const matches = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM "CustomerDocument" WHERE "tenantId"=${tenantId} AND "customerId"<>${customerId} AND kind=${kind} AND upper(regexp_replace(number,'[[:space:]-]','','g'))=${number} LIMIT 1`;
      if (matches.length)
        throw new Error(
          "This document number is already registered to another customer. Review that profile or confirm it is a different person.",
        );
    }
    const issuedOn = day(f, "issuedOn"),
      expiresOn = day(f, "expiresOn");
    if (issuedOn && expiresOn && expiresOn < issuedOn)
      throw new Error("Expiry cannot precede issue date");
    const assetId = text(f, "assetId") || null;
    if (assetId) {
      const asset = await tx.asset.findUniqueOrThrow({
        where: { tenantId_id: { tenantId, id: assetId }, customerId },
      });
      if (asset.jobId) await checkJob(tx, ctx, asset.jobId);
    }
    const fields = {
      customerId,
      kind,
      visaType,
      number: text(f, "number", 1, 100),
      issuingCountry: text(f, "issuingCountry", 0, 100),
      issuedOn,
      expiresOn,
      notes: text(f, "notes"),
      assetId,
    };
    if (text(f, "id"))
      await tx.customerDocument.update({
        where: { tenantId_id: { tenantId, id: text(f, "id") }, customerId },
        data: fields,
      });
    else await tx.customerDocument.create({ data: { tenantId, ...fields } });
    return {
      success: "Document details saved.",
      link: `/t/${tenantId}/customers?id=${customerId}`,
    };
  }
  if (op === "employee.document") {
    const employeeId = text(f, "employeeId", 1, 100);
    const employee = await tx.employee.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: employeeId } },
    });
    await checkBranch(tx, ctx, employee.branchId);
    const kind = z
      .enum([
        "passport",
        "emirates_id",
        "visa",
        "labour_card",
        "insurance",
        "other",
      ])
      .parse(f.get("kind"));
    const issuedOn = day(f, "issuedOn"),
      expiresOn = day(f, "expiresOn");
    if (issuedOn && expiresOn && expiresOn < issuedOn)
      throw new Error("Expiry cannot precede issue date");
    const fields = {
      employeeId,
      kind,
      number: text(f, "number", 1, 100),
      issuer: text(f, "issuer", 0, 150),
      issuedOn,
      expiresOn,
      visaType:
        kind === "visa"
          ? z
              .enum(["visit", "employment", "residence", "other"])
              .parse(f.get("visaType"))
          : "",
      notes: text(f, "notes"),
    };
    const documentId = text(f, "id");
    if (documentId)
      await tx.employeeDocument.update({
        where: { tenantId_id: { tenantId, id: documentId }, employeeId },
        data: fields,
      });
    else await tx.employeeDocument.create({ data: { tenantId, ...fields } });
    return {
      success: "Employee document saved.",
      link: `/t/${tenantId}/employees?id=${employeeId}`,
    };
  }
  const branchId = text(f, "branchId", 1, 100);
  await checkBranch(tx, ctx, branchId);
  const oldEmployee = text(f, "id")
    ? await tx.employee.findUniqueOrThrow({
        where: { tenantId_id: { tenantId, id: text(f, "id") } },
      })
    : null;
  if (oldEmployee) await checkBranch(tx, ctx, oldEmployee.branchId);
  if (oldEmployee?.userId) permitted(ctx, "users.manage");
  const userId = text(f, "userId") || null,
    active = f.get("active") !== "false";
  if (!active && oldEmployee?.userId && oldEmployee.userId !== userId) {
    const oldMember = await tx.membership.findUniqueOrThrow({
      where: { tenantId_userId: { tenantId, userId: oldEmployee.userId } },
      include: { role: true },
    });
    if (oldMember.role.owner)
      throw new Error(
        "Owner access cannot be changed through an employee record",
      );
    await tx.membership.update({
      where: { id: oldMember.id },
      data: { active: false },
    });
    await tx.session.deleteMany({ where: { userId: oldEmployee.userId } });
  }
  if (userId) {
    permitted(ctx, "users.manage");
    const member = await tx.membership.findUniqueOrThrow({
      where: { tenantId_userId: { tenantId, userId } },
      include: { role: true },
    });
    if (member.role.owner)
      throw new Error("Use a staff membership, not the tenant owner");
    if (!member.branchIds.includes(branchId))
      throw new Error("Staff login must have access to this branch");
    if (!active) {
      await tx.membership.update({
        where: { id: member.id },
        data: { active: false },
      });
      await tx.session.deleteMany({ where: { userId } });
    }
  }
  const fields = {
    branchId,
    userId,
    active,
    staffNumber: text(f, "staffNumber", 1, 50),
    name: text(f, "name", 1, 150),
    jobTitle: text(f, "jobTitle", 1, 150),
    email: text(f, "email", 0, 150),
    phone: text(f, "phone", 0, 50),
    joinedOn: day(f, "joinedOn"),
    employmentStatus: z
      .enum(["unspecified", "probation", "permanent", "contract"])
      .parse(
        f.get("employmentStatus") ??
          oldEmployee?.employmentStatus ??
          "unspecified",
      ),
    probationEndsOn: f.has("probationEndsOn")
      ? day(f, "probationEndsOn")
      : (oldEmployee?.probationEndsOn ?? null),
    notes: text(f, "notes"),
  };
  let employeeId = text(f, "id");
  if (text(f, "id")) {
    const old = await tx.employee.findUniqueOrThrow({
      where: { tenantId_id: { tenantId, id: text(f, "id") } },
    });
    await checkBranch(tx, ctx, old.branchId);
    await tx.employee.update({ where: { id: old.id }, data: fields });
  } else
    employeeId = (await tx.employee.create({ data: { tenantId, ...fields } }))
      .id;
  return {
    success: "Employee record saved.",
    link: `/t/${tenantId}/employees?id=${employeeId}`,
  };
}
