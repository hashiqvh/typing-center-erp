import type { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { z } from "zod";
export const D = Decimal;
export const decimal = (value: Prisma.Decimal.Value) => new D(value);
export const rounded = (value: Prisma.Decimal.Value) =>
  decimal(value).toDecimalPlaces(2, D.ROUND_HALF_UP);
export const amountSchema = z
  .string()
  .regex(
    /^\d{1,10}(\.\d{1,2})?$/,
    "Use a positive amount with at most two decimal places",
  );
const quantity = z
  .string()
  .regex(/^\d{1,6}(\.\d{1,3})?$/)
  .refine((s) => decimal(s).gt(0), "Quantity must be positive");
export const inputLine = z.object({
  id: z.string().min(1).max(80),
  serviceId: z.string().max(100).optional(),
  component: z.string().max(100).optional(),
  group: z.string().max(200).optional(),
  taxInclusive: z.boolean().optional(),
  description: z.string().trim().min(1).max(250),
  arabicDescription: z.string().max(250).default(""),
  category: z.enum(["government", "service", "other"]),
  quantity,
  unitPrice: amountSchema,
  discount: amountSchema.default("0"),
  taxTreatment: z.enum(["standard", "zero", "exempt", "outside"]),
});
export type LineInput = z.input<typeof inputLine>;
export type BillLine = z.output<typeof inputLine> & {
  subtotal: string;
  net: string;
  tax: string;
  total: string;
  taxRate: string;
  sourceLineId?: string;
  itemDiscount?: string;
  documentDiscount?: string;
};
export function calculateLines(
  raw: unknown,
  overallDiscount = "0",
  serviceDiscountOnly = false,
) {
  const input = z.array(inputLine).min(1).max(100).parse(raw);
  const overall = decimal(amountSchema.parse(overallDiscount));
  if (new Set(input.map((l) => l.id)).size !== input.length)
    throw new Error("Duplicate line identifiers");
  const bases = input.map((l) => {
    if (
      serviceDiscountOnly &&
      l.category !== "service" &&
      decimal(l.discount).gt(0)
    )
      throw new Error("Discounts apply to service charges only");
    const amount = rounded(decimal(l.quantity).mul(l.unitPrice));
    if (decimal(l.discount).gt(amount))
      throw new Error("Discount exceeds line amount");
    const net = amount.minus(l.discount);
    return !l.taxInclusive && l.taxTreatment === "standard"
      ? net.plus(rounded(net.mul("0.05")))
      : net;
  });
  const discountBases = bases.map((base, i) =>
    serviceDiscountOnly && input[i].category !== "service" ? decimal(0) : base,
  );
  const eligible = discountBases.reduce((a, b) => a.plus(b), decimal(0));
  if (overall.gt(eligible))
    throw new Error("Overall discount exceeds the remaining amount");
  // Allocate whole cents proportionally, then distribute residual cents by remainder.
  const shares = discountBases.map((base) =>
    eligible.eq(0)
      ? decimal(0)
      : overall.mul(base).div(eligible).toDecimalPlaces(2, D.ROUND_DOWN),
  );
  let cents = Number(
    overall
      .minus(shares.reduce((a, b) => a.plus(b), decimal(0)))
      .mul(100)
      .toFixed(0),
  );
  const order = discountBases
    .map((base, i) => ({
      i,
      remainder: eligible.eq(0)
        ? decimal(0)
        : overall.mul(base).div(eligible).minus(shares[i]),
    }))
    .sort((a, b) => b.remainder.comparedTo(a.remainder));
  for (const { i } of order)
    if (cents > 0 && shares[i].lt(bases[i])) {
      shares[i] = shares[i].plus("0.01");
      cents--;
    }
  const lines: BillLine[] = input.map((l, i) => {
    const subtotal = rounded(decimal(l.quantity).mul(l.unitPrice));
    let discount = decimal(l.discount).plus(shares[i]);
    const payable = bases[i].minus(shares[i]);
    const taxRate = l.taxTreatment === "standard" ? "5" : "0";
    const tax =
      shares[i].gt(0) || l.taxInclusive
        ? rounded(payable.mul(taxRate).div(decimal(100).plus(taxRate)))
        : rounded(subtotal.minus(l.discount).mul(taxRate).div(100));
    const net = payable.minus(tax);
    if (!l.taxInclusive) discount = subtotal.minus(net);
    return {
      ...l,
      unitPrice: decimal(l.unitPrice).toFixed(2),
      itemDiscount: decimal(l.discount).toFixed(2),
      documentDiscount: shares[i].toFixed(2),
      discount: discount.toFixed(2),
      subtotal: subtotal.toFixed(2),
      net: net.toFixed(2),
      tax: tax.toFixed(2),
      total: net.plus(tax).toFixed(2),
      taxRate,
    };
  });
  return summarizeLines(lines);
}
export function summarizeLines(lines: BillLine[]) {
  const sum = (k: "subtotal" | "discount" | "tax" | "total") =>
    lines.reduce((n, l) => n.plus(l[k]), decimal(0));
  return {
    lines,
    subtotal: sum("subtotal"),
    discount: sum("discount"),
    tax: sum("tax"),
    total: sum("total"),
  };
}
export function creditLines(
  original: BillLine[],
  previous: BillLine[],
  quantities: Record<string, string>,
) {
  const lines: BillLine[] = [];
  for (const line of original) {
    const q = decimal(quantities[line.id] || 0);
    if (q.eq(0)) continue;
    if (!/^\d{1,6}(\.\d{1,3})?$/.test(quantities[line.id]) || q.lt(0))
      throw new Error("Invalid credit quantity");
    const prior = previous.filter((l) => l.sourceLineId === line.id);
    const used = prior.reduce((a, l) => a.plus(l.quantity), decimal(0));
    const available = decimal(line.quantity).minus(used);
    if (q.gt(available))
      throw new Error("Credit quantity exceeds the uncredited quantity");
    // Allocate cumulative rounded net/discount/tax, then subtract prior credits.
    // This prevents repeated small credits from over-refunding a rounding cent.
    const portion = (key: "discount" | "net" | "tax") =>
      rounded(decimal(line[key]).mul(used.plus(q)).div(line.quantity)).minus(
        prior.reduce((sum, l) => sum.plus(l[key]), decimal(0)),
      );
    const net = portion("net"),
      discount = portion("discount"),
      tax = portion("tax");
    const subtotal = net.plus(discount).plus(line.taxInclusive ? tax : 0);
    lines.push({
      ...line,
      id: `credit-${line.id}`,
      sourceLineId: line.id,
      quantity: q.toString(),
      subtotal: subtotal.toFixed(2),
      discount: discount.toFixed(2),
      net: net.toFixed(2),
      tax: tax.toFixed(2),
      total: net.plus(tax).toFixed(2),
    });
  }
  if (!lines.length) throw new Error("Choose at least one quantity to credit");
  return summarizeLines(lines);
}
export function invoiceBalance(
  total: Prisma.Decimal.Value,
  credits: Prisma.Decimal.Value,
  allocated: Prisma.Decimal.Value,
) {
  return decimal(total).minus(credits).minus(allocated);
}

// Keep document-level discounts in the summary, while accounting retains VAT allocation.
export function displayBillLines(
  lines: BillLine[],
  kind = "invoice",
): BillLine[] {
  if (
    kind === "credit" ||
    !lines.some((l) => decimal(l.documentDiscount ?? 0).gt(0))
  )
    return lines;
  return calculateLines(
    lines.map((l) => ({ ...l, discount: l.itemDiscount ?? l.discount })),
  ).lines;
}
