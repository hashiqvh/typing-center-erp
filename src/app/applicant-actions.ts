"use server";
import { tenantAccess } from "@/lib/auth";
import { runOperation } from "@/lib/operations";
import { revalidatePath } from "next/cache";
export async function createDocumentApplicant(
  tenantId: string,
  form: FormData,
): Promise<{ id?: string; name?: string; error?: string }> {
  try {
    form.delete("id");
    const row = await tenantAccess(
      tenantId,
      "customers.edit",
      true,
      async (tx, ctx) => {
        const result = await runOperation(tx, ctx, "applicant.save", form);
        if (!result.applicantId)
          throw new Error("Applicant could not be saved");
        return tx.applicant.findFirstOrThrow({
          where: {
            tenantId,
            id: result.applicantId,
            customerId: String(form.get("customerId")),
          },
          select: { id: true, name: true },
        });
      },
    );
    revalidatePath(`/t/${tenantId}/customers`);
    return { id: row.id, name: row.name };
  } catch (e) {
    return {
      error: e instanceof Error ? e.message : "Could not save applicant",
    };
  }
}
