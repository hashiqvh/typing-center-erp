import { z } from "zod";
export const bankSchema = z
  .object({
    bankName: z.string().trim().min(1).max(100),
    accountHolder: z.string().trim().min(1).max(150),
    accountNumber: z.string().trim().max(50),
    iban: z
      .string()
      .transform((v) => v.replace(/\s/g, "").toUpperCase())
      .refine((v) => {
        if (!v) return true;
        if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(v)) return false;
        const digits = (v.slice(4) + v.slice(0, 4)).replace(/[A-Z]/g, (c) =>
          String(c.charCodeAt(0) - 55),
        );
        let n = 0;
        for (const d of digits) n = (n * 10 + Number(d)) % 97;
        return n === 1;
      }, "Enter a valid IBAN"),
    swift: z
      .string()
      .trim()
      .toUpperCase()
      .refine(
        (v) => !v || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v),
        "Enter an 8 or 11 character SWIFT code",
      ),
  })
  .refine(
    (v) => !!(v.accountNumber || v.iban),
    "Enter an account number or IBAN",
  );
export type BankSnapshot = z.infer<typeof bankSchema>;
export function bankSnapshot(b: BankSnapshot): BankSnapshot {
  return {
    bankName: b.bankName,
    accountHolder: b.accountHolder,
    accountNumber: b.accountNumber,
    iban: b.iban,
    swift: b.swift,
  };
}
