"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import * as OTPAuth from "otpauth";
import { db, scoped, audit } from "@/lib/db";
import {
  digest,
  token,
  verifyPassword,
  hashPassword,
  decrypt,
  encrypt,
} from "@/lib/crypto";
import { newSession, session, rateLimit } from "@/lib/auth";
import { sendMail, appUrl } from "@/lib/mail";
import { z } from "zod";
import { requestDomain } from "@/lib/request-domain";
export type Result = { error?: string; success?: string; link?: string };
export async function login(_: Result, form: FormData): Promise<Result> {
  let target = "/workspaces";
  try {
    const email = z.email().parse(form.get("email")).toLowerCase();
    const password = z.string().max(256).parse(form.get("password"));
    await rateLimit(`login:${email}`);
    const u = await db.user.findUnique({ where: { email } });
    if (!u || !verifyPassword(password, u.password))
      return { error: "Email or password is incorrect." };
    const platform = form.get("portal") === "platform";
    if (platform !== u.platform)
      return {
        error: platform
          ? "Use a platform administrator account."
          : "Use the platform sign-in for this account.",
      };
    const domain = await requestDomain();
    if (domain) {
      if (u.platform)
        return { error: "Use the main platform domain for administration." };
      const member = await scoped(u.id, domain.tenantId, false, (tx) =>
        tx.membership.findUnique({
          where: {
            tenantId_userId: { tenantId: domain.tenantId, userId: u.id },
          },
        }),
      );
      if (!member?.active)
        return { error: "You do not have access to this typing center." };
    }
    if (!u.platform && !domain) {
      const active = await scoped(u.id, "", false, (tx) =>
        tx.membership.count({ where: { userId: u.id, active: true } }),
      );
      if (!active)
        return {
          error:
            "Your login is disabled or has no active business access. Contact your administrator.",
        };
    }
    await newSession(u.id);
    target = domain
      ? `/t/${domain.tenantId}/overview`
      : u.platform
        ? "/mfa"
        : "/workspaces";
  } catch {
    return { error: "Sign-in failed. Check your details, or try again later." };
  }
  redirect(target);
}
export async function logout() {
  const s = await session();
  if (s) await db.session.deleteMany({ where: { id: s.id } });
  (await cookies()).delete("erp_session");
  redirect("/login");
}
export async function setupMfa() {
  const s = await session();
  if (!s || !s.user.platform || s.user.totpEnabled)
    throw new Error("Not permitted");
  const secret = new OTPAuth.Secret({ size: 20 });
  await db.user.update({
    where: { id: s.userId },
    data: { totpSecret: encrypt(secret.base32) },
  });
  return new OTPAuth.TOTP({
    issuer: "Typing Center ERP",
    label: s.user.email,
    secret,
  }).toString();
}
export async function verifyMfa(_: Result, f: FormData): Promise<Result> {
  try {
    const s = await session();
    if (!s?.user.platform || !s.user.totpSecret)
      return { error: "Set up an authenticator first." };
    await rateLimit(`mfa:${s.userId}`);
    const totp = new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(decrypt(s.user.totpSecret)),
    });
    const delta = totp.validate({ token: String(f.get("code")), window: 1 });
    const step = Math.floor(Date.now() / 30000) + (delta ?? 0);
    if (delta === null) return { error: "Invalid authenticator code." };
    const updated = await db.user.updateMany({
      where: { id: s.userId, lastTotpStep: { lt: step } },
      data: { totpEnabled: true, lastTotpStep: step },
    });
    if (!updated.count)
      return { error: "This code was already used. Wait for a new code." };
    await db.session.delete({ where: { id: s.id } });
    await newSession(s.userId, true);
  } catch {
    return { error: "Verification failed. Try again later." };
  }
  redirect("/platform");
}
export async function requestReset(_: Result, f: FormData): Promise<Result> {
  try {
    const email = z.email().parse(f.get("email")).toLowerCase();
    await rateLimit(`reset:${email}`, 3);
    const u = await db.user.findUnique({ where: { email } });
    if (u) {
      const raw = token();
      await db.authToken.create({
        data: {
          id: digest(raw),
          userId: u.id,
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        },
      });
      const sent = await sendMail(
        email,
        "Reset your ERP password",
        `${appUrl()}/reset?token=${raw}`,
      );
      if (!sent)
        return {
          success: "Local development reset link (SMTP is not configured).",
          link: `/reset?token=${raw}`,
        };
    }
    return {
      success:
        "If this email is registered, a password reset link has been sent.",
    };
  } catch {
    return { error: "Unable to request a reset. Try again later." };
  }
}
export async function resetPassword(_: Result, f: FormData): Promise<Result> {
  try {
    const password = z.string().min(12).max(128).parse(f.get("password"));
    const id = digest(String(f.get("token")));
    await rateLimit(`reset-token:${id}`);
    await db.$transaction(async (tx) => {
      const t = await tx.authToken.findUnique({ where: { id } });
      if (!t || t.expiresAt < new Date()) throw new Error("Expired");
      await tx.authToken.delete({ where: { id } });
      await tx.user.update({
        where: { id: t.userId },
        data: { password: hashPassword(password) },
      });
      await tx.session.deleteMany({ where: { userId: t.userId } });
      await tx.authToken.deleteMany({ where: { userId: t.userId } });
    });
    return { success: "Password changed. Sign in with your new password." };
  } catch {
    return {
      error: "Invalid or expired link, or password shorter than 12 characters.",
    };
  }
}
export async function acceptInvite(_: Result, f: FormData): Promise<Result> {
  try {
    const raw = z.string().length(64).parse(f.get("token"));
    await rateLimit(`invite:${digest(raw)}`);
    const name = z.string().min(2).max(100).parse(f.get("name"));
    const password = String(f.get("password") ?? "");
    // Token lookup is isolated to a security-definer function returning only invitation routing fields.
    const found = await db.$queryRaw<
      { tenantId: string; email: string }[]
    >`SELECT * FROM lookup_invitation(${digest(raw)})`;
    if (!found[0]) throw new Error("Invitation expired or already accepted");
    const domain = await requestDomain();
    if (domain && domain.tenantId !== found[0].tenantId)
      throw new Error("Use the main ERP domain to accept this invitation.");
    await scoped("", found[0].tenantId, false, async (tx) => {
      const invite = await tx.invitation.findUniqueOrThrow({
        where: { tokenHash: digest(raw) },
      });
      if (invite.acceptedAt || invite.expiresAt < new Date())
        throw new Error("Invitation expired");
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: invite.tenantId },
        include: { plan: true },
      });
      if (tenant.status !== "active" || tenant.renewsAt < new Date())
        throw new Error("Workspace is not active");
      const count = await tx.membership.count({
        where: { tenantId: tenant.id, active: true },
      });
      if (count >= tenant.plan.maxUsers) throw new Error("User limit reached");
      const inviteRole = await tx.role.findUniqueOrThrow({
        where: { id: invite.roleId },
      });
      if (
        inviteRole.owner &&
        (await tx.membership.count({
          where: { tenantId: tenant.id, active: true, roleId: invite.roleId },
        }))
      )
        throw new Error("This workspace already has an owner");
      let u = await tx.user.findUnique({ where: { email: invite.email } });
      if (
        u &&
        (await tx.membership.count({
          where: { tenantId: tenant.id, userId: u.id, active: true },
        }))
      )
        throw new Error("This account is already an active member");
      if (u) {
        const s = await session();
        if (!s || s.userId !== u.id || u.platform)
          throw new Error(
            "Sign in to your existing account before accepting this invitation",
          );
      } else
        u = await tx.user.create({
          data: {
            email: invite.email,
            name,
            password: hashPassword(z.string().min(12).max(128).parse(password)),
          },
        });
      await tx.membership.upsert({
        where: { tenantId_userId: { tenantId: tenant.id, userId: u.id } },
        create: {
          tenantId: tenant.id,
          userId: u.id,
          roleId: invite.roleId,
          branchIds: invite.branchIds,
        },
        update: {
          active: true,
          roleId: invite.roleId,
          branchIds: invite.branchIds,
        },
      });
      await tx.invitation.update({
        where: { id: invite.id },
        data: { acceptedAt: new Date() },
      });
      await audit(tx, u.id, tenant.id, "invitation.accepted", invite.email);
    });
    return { success: "Invitation accepted. Sign in to open your workspace." };
  } catch (e) {
    return {
      error: e instanceof Error ? e.message : "Unable to accept invitation",
    };
  }
}

export async function skipMfa(): Promise<Result> {
  const s = await session();
  if (!s?.user.platform)
    return { error: "Sign in with your platform account first." };
  const allowed = await scoped(s.userId, "", true, async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: s.userId } });
    if (user.totpEnabled) return false;
    await tx.session.deleteMany({ where: { id: s.id } });
    await audit(
      tx,
      s.userId,
      null,
      "admin.mfa_setup_skipped",
      "Administrator deferred initial authenticator enrollment",
    );
    return true;
  });
  if (!allowed)
    return {
      error:
        "Two-step verification is already enabled. Enter your authenticator code.",
    };
  await newSession(s.userId, false, true);
  redirect("/platform");
}
