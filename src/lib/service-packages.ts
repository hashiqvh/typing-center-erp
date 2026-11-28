import { z } from "zod";
import { amountSchema, calculateLines, type LineInput } from "./billing";

export const packageItemSchema = z.object({
  name: z.string().trim().min(1).max(150),
  amount: amountSchema,
  category: z.enum(["government", "service", "other"]),
  taxTreatment: z.enum(["standard", "zero", "exempt", "outside"]),
});
export const packageSchema = z.array(packageItemSchema).min(1).max(30);
export type PackageItem = z.infer<typeof packageItemSchema>;
export function packageLines(
  items: PackageItem[],
  serviceId?: string,
): LineInput[] {
  return packageSchema.parse(items).map((item, i) => ({
    id: String(i),
    serviceId,
    description: item.name,
    arabicDescription: "",
    category: item.category,
    quantity: "1",
    unitPrice: item.amount,
    discount: "0",
    taxTreatment: item.taxTreatment,
  }));
}
export function packageTotals(items: PackageItem[]) {
  return calculateLines(
    packageLines(items).map((l) => ({ ...l, taxInclusive: true })),
  );
}
