"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, session, rateLimit } from "@/lib/auth";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/crypto";
import type { Result } from "@/app/auth-actions";
export async function saveProfile(_: Result, f: FormData): Promise<Result> {
  const user = await requireUser();
  try {
    const data = z
      .object({
        name: z.string().trim().min(1).max(100),
        appearance: z.enum(["light", "dark", "system"]),
      })
      .parse(Object.fromEntries(f));
    await db.user.update({ where: { id: user.id }, data });
    const c = await cookies();
    c.delete("workspace-theme");
    c.delete("platform-theme");
    revalidatePath("/", "layout");
    return { success: "Profile updated." };
  } catch {
    return { error: "Enter your name and a valid appearance setting." };
  }
}
export async function changePassword(_: Result, f: FormData): Promise<Result> {
  const user = await requireUser();
  const current = await session();
  if (!current) return { error: "Sign in again." };
  try {
    await rateLimit(`profile-password:${user.id}`, 5);
    const password = z.string().min(12).max(128).parse(f.get("newPassword"));
    if (password !== f.get("confirmPassword"))
      return { error: "New passwords do not match." };
    if (!verifyPassword(String(f.get("currentPassword") ?? ""), user.password))
      return { error: "Current password is incorrect." };
    await db.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: user.id, password: user.password },
        data: { password: hashPassword(password) },
      });
      if (changed.count !== 1)
        throw new Error("Account changed. Sign in again.");
      await tx.session.deleteMany({
        where: { userId: user.id, id: { not: current.id } },
      });
    });
    return {
      success: "Password changed. Other sessions have been signed out.",
    };
  } catch {
    return {
      error:
        "Unable to change password. Use 12–128 characters, or try again later.",
    };
  }
}
