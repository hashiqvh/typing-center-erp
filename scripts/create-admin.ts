import "dotenv/config";
import { db } from "../src/lib/db";
import { hashPassword } from "../src/lib/crypto";
import { z } from "zod";
async function main() {
  const email = z.email().parse(process.env.ADMIN_EMAIL).toLowerCase();
  const password = z
    .string()
    .min(12)
    .max(128)
    .parse(process.env.ADMIN_PASSWORD);
  const existing = await db.user.findUnique({ where: { email } });
  if (existing)
    throw new Error(
      "An account with this email already exists. No changes made.",
    );
  await db.user.create({
    data: {
      email,
      name: process.env.ADMIN_NAME ?? "Platform owner",
      password: hashPassword(password),
      platform: true,
    },
  });
  console.log(
    "Platform administrator created. Authenticator enrollment can be completed or skipped on first sign-in.",
  );
}
main().finally(() => db.$disconnect());
