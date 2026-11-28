import { z } from "zod";
export const settingsSchema = z.object({
  quoteDays: z.number().int().min(1).max(365).default(14),
  invoiceDays: z.number().int().min(0).max(365).default(14),
  quoteReminders: z
    .array(z.number().int().min(0).max(365))
    .max(10)
    .default([3]),
  invoiceReminders: z
    .array(z.number().int().min(0).max(365))
    .max(10)
    .default([0, 7, 14]),
  expiryReminders: z
    .array(z.number().int().min(0).max(365))
    .max(10)
    .default([30, 7, 1, 0]),
  automaticEmail: z.boolean().default(false),
});
export const workflowSettings = (value: unknown) =>
  settingsSchema.parse(value ?? {});
