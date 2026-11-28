"use server";
import { cookies } from "next/headers";
import { tenantAccess } from "@/lib/auth";
import { checkBranch } from "@/lib/operation-access";
export async function switchBranch(tenantId: string, branchId: string) {
  await tenantAccess(tenantId, "dashboard.view", false, async (tx, ctx) => {
    if (branchId) await checkBranch(tx, ctx, branchId);
  });
  (await cookies()).set(`branch-${tenantId}`, branchId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 31536000,
  });
}
