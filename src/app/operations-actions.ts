"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { tenantAccess } from "@/lib/auth";
import { operationPermissions, runOperation } from "@/lib/operations";
import type { Result } from "./auth-actions";
export async function operate(_: Result, f: FormData): Promise<Result> {
  try {
    const tenantId = z.string().min(1).parse(f.get("tenantId"));
    const op = z.string().parse(f.get("op"));
    const permission = operationPermissions[op];
    if (!permission) throw new Error("Unknown action");
    const input = f.get("file");
    const file =
      input instanceof File
        ? { bytes: Buffer.from(await input.arrayBuffer()), name: input.name }
        : undefined;
    const selectedBranch = (await cookies()).get(`branch-${tenantId}`)?.value;
    const result = await tenantAccess(
      tenantId,
      permission,
      true,
      async (tx, ctx) => {
        if (["quote.save", "invoice.save"].includes(op) && !ctx.role.owner) {
          const recordId = String(f.get("id") || "");
          const branchId = recordId
            ? (
                await tx.bill.findUniqueOrThrow({
                  where: { tenantId_id: { tenantId, id: recordId } },
                })
              ).branchId
            : ctx.member.branchIds.length === 1
              ? ctx.member.branchIds[0]
              : selectedBranch;
          if (!branchId)
            throw new Error(
              "Select a specific branch in the header before creating a document.",
            );
          f.set("branchId", branchId);
        }
        return runOperation(tx, ctx, op, f, file);
      },
    );
    revalidatePath(`/t/${tenantId}`, "layout");
    return result;
  } catch (e) {
    if (e instanceof z.ZodError)
      return {
        error: e.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join(". "),
      };
    if (e && typeof e === "object" && "code" in e) {
      if (e.code === "P2002")
        return {
          error:
            "This reference already exists. Check the existing record before retrying.",
        };
      if (e.code === "P2034" || e.code === "40001")
        return {
          error:
            "A concurrent change occurred. Retry this same request safely.",
        };
      if (e.code === "P2025")
        return { error: "Record not found or not accessible." };
      return {
        error:
          "Unable to save this record. Check its linked records and try again.",
      };
    }
    return {
      error: e instanceof Error ? e.message : "Unable to save changes.",
    };
  }
}

// Keep redirect outside operate's error handler: Next.js uses a thrown response.
export async function saveService(
  state: Result,
  form: FormData,
): Promise<Result> {
  form.set("op", "service.save");
  const result = await operate(state, form);
  if (result.success) {
    const tenantId = z.string().min(1).parse(form.get("tenantId"));
    redirect(`/t/${tenantId}/services`);
  }
  return result;
}

export async function savePackage(
  state: Result,
  form: FormData,
): Promise<Result> {
  form.set("op", "package.save");
  const result = await operate(state, form);
  if (result.success && result.link) redirect(result.link);
  return result;
}

export async function createInvoiceJobAction(
  state: Result,
  form: FormData,
): Promise<Result> {
  form.set("op", "invoice.job");
  const result = await operate(state, form);
  if (result.success && result.link) redirect(result.link);
  return result;
}
