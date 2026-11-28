"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createOwnerLogin, manageOwnerLogin } from "@/lib/platform-owners";
import { generateTenantSlug, normalizeDomain } from "@/lib/domains";
import { db, scoped, audit, type Tx } from "@/lib/db";
import {
  requirePlatform,
  requireUser,
  tenantAccess,
  rateLimit,
} from "@/lib/auth";
import {
  permissions,
  presets,
  validColor,
  type Permission,
} from "@/lib/permissions";
import { token, digest } from "@/lib/crypto";
import { sendMail, appUrl } from "@/lib/mail";
import type { Result } from "./auth-actions";
const text = (f: FormData, k: string, min = 1, max = 150) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .parse(f.get(k) ?? "");
const number = (f: FormData, k: string) =>
  z.coerce.number().int().min(1).max(1000000).parse(f.get(k));
const date = (f: FormData, k: string) => z.coerce.date().parse(f.get(k));
async function invitation(
  tx: Tx,
  tenantId: string,
  email: string,
  roleId: string,
  branchIds: string[],
) {
  const raw = token();
  await tx.invitation.updateMany({
    where: { tenantId, email, acceptedAt: null },
    data: { expiresAt: new Date(0) },
  });
  await tx.invitation.create({
    data: {
      tenantId,
      email,
      roleId,
      branchIds,
      tokenHash: digest(raw),
      expiresAt: new Date(Date.now() + 7 * 86400000),
    },
  });
  return `${appUrl()}/accept-invite?token=${raw}`;
}
async function deliver(email: string, link: string): Promise<Result> {
  try {
    const sent = await sendMail(
      email,
      "Your typing center workspace invitation",
      `Accept your invitation (expires in 7 days): ${link}`,
    );
    return {
      success: sent
        ? "Invitation sent."
        : "Invitation created. Copy this link to the invited user.",
      ...(!sent ? { link } : {}),
    };
  } catch {
    return {
      success:
        "Saved. Email delivery failed; share this invitation link securely.",
      link,
    };
  }
}
export async function mutate(_: Result, f: FormData): Promise<Result> {
  try {
    const op = text(f, "op");
    let result: Result = { success: "Changes saved." };
    if (op.startsWith("platform.")) {
      const user = await requirePlatform();
      await scoped(user.id, "", true, async (tx) => {
        if (op === "platform.plan") {
          const existing = await tx.plan.findUnique({
            where: { name: text(f, "name") },
            include: {
              tenants: {
                include: {
                  _count: {
                    select: {
                      memberships: { where: { active: true } },
                      branches: { where: { active: true } },
                    },
                  },
                },
              },
            },
          });
          if (
            existing?.tenants.some(
              (t) =>
                t._count.memberships > number(f, "maxUsers") ||
                t._count.branches > number(f, "maxBranches") ||
                Number(t.storageUsedBytes) + (t.logo?.length ?? 0) >
                  number(f, "storageMb") * 1024 * 1024,
            )
          )
            throw new Error("Plan limits are below existing tenant usage");
          await tx.plan.upsert({
            where: { name: text(f, "name") },
            create: {
              name: text(f, "name"),
              monthlyPrice: z.coerce
                .number()
                .min(0)
                .max(1000000)
                .parse(f.get("price")),
              maxBranches: number(f, "maxBranches"),
              maxUsers: number(f, "maxUsers"),
              storageMb: number(f, "storageMb"),
            },
            update: {
              monthlyPrice: z.coerce
                .number()
                .min(0)
                .max(1000000)
                .parse(f.get("price")),
              maxBranches: number(f, "maxBranches"),
              maxUsers: number(f, "maxUsers"),
              storageMb: number(f, "storageMb"),
            },
          });
          await audit(tx, user.id, null, op, text(f, "name"));
        } else if (op === "platform.tenant") {
          const plan = await tx.plan.findUniqueOrThrow({
            where: { id: text(f, "planId") },
          });
          const tenant = await tx.tenant.create({
            data: {
              name: text(f, "name"),
              slug: generateTenantSlug(text(f, "name")),
              ...(String(f.get("customDomain") ?? "").trim()
                ? {
                    customDomain: {
                      create: {
                        hostname: normalizeDomain(
                          String(f.get("customDomain")),
                        ),
                        verificationToken: token(),
                      },
                    },
                  }
                : {}),
              planId: plan.id,
              renewsAt: date(f, "renewsAt"),
            },
          });
          const branch = await tx.branch.create({
            data: { tenantId: tenant.id, name: "Main branch", code: "MAIN" },
          });
          for (const [name, p] of Object.entries(presets)) {
            await tx.role.create({
              data: {
                tenantId: tenant.id,
                name,
                owner: name === "Owner",
                permissions: p,
              },
            });
          }
          await createOwnerLogin(tx, tenant.id, f);
          await audit(tx, user.id, null, op, `Created ${tenant.name}`);
          result = {
            success:
              "Tenant and owner login created. Share the email and password directly with the owner.",
          };
        } else if (op === "platform.subscription") {
          const id = text(f, "tenantId");
          const plan = await tx.plan.findUniqueOrThrow({
            where: { id: text(f, "planId") },
          });
          const users = await tx.membership.count({
            where: { tenantId: id, active: true },
          });
          const branches = await tx.branch.count({
            where: { tenantId: id, active: true },
          });
          if (users > plan.maxUsers || branches > plan.maxBranches)
            throw new Error("Plan limits are below current usage");
          await tx.tenant.update({
            where: { id },
            data: {
              planId: plan.id,
              status: z.enum(["active", "suspended"]).parse(f.get("status")),
              subscription: z
                .enum(["trial", "paid"])
                .parse(f.get("subscription")),
              renewsAt: date(f, "renewsAt"),
            },
          });
          await audit(tx, user.id, null, op, id);
        } else if (op === "platform.payment") {
          await tx.subscriptionPayment.create({
            data: {
              tenantId: text(f, "tenantId"),
              amount: z.coerce
                .number()
                .positive()
                .max(1000000)
                .parse(f.get("amount")),
              reference: text(f, "reference"),
              paidAt: date(f, "paidAt"),
            },
          });
          await audit(tx, user.id, null, op, text(f, "tenantId"));
        } else if (op === "platform.owner-create") {
          const tenantId = text(f, "tenantId");
          await createOwnerLogin(tx, tenantId, f);
          await audit(tx, user.id, null, op, tenantId);
          result = { success: "Owner login created. No email was sent." };
        } else if (op === "platform.owner-login") {
          const tenantId = text(f, "tenantId");
          const operation = z
            .enum(["password", "disable", "enable"])
            .parse(f.get("operation"));
          await manageOwnerLogin(
            tx,
            tenantId,
            text(f, "membershipId"),
            operation,
            f.get("password"),
          );
          await audit(
            tx,
            user.id,
            null,
            `platform.owner.${operation}`,
            tenantId,
          );
          result = {
            success:
              operation === "password"
                ? "Password updated. Existing sessions and reset links have been revoked."
                : operation === "disable"
                  ? "Owner login disabled for this tenant."
                  : "Owner login enabled.",
          };
        } else if (op === "platform.tenant-access") {
          const tenantId = text(f, "tenantId");
          const status = z.enum(["active", "suspended"]).parse(f.get("status"));
          await tx.tenant.update({ where: { id: tenantId }, data: { status } });
          const members = await tx.membership.findMany({
            where: { tenantId },
            select: { userId: true },
          });
          await tx.session.deleteMany({
            where: { userId: { in: members.map((m) => m.userId) } },
          });
          await audit(tx, user.id, null, op, `${tenantId}: ${status}`);
          result = {
            success:
              status === "suspended"
                ? "Tenant disabled. All tenant access is blocked."
                : "Tenant enabled.",
          };
        } else throw new Error("Unknown action");
        return null;
      });
    } else if (op === "appearance") {
      const u = await requireUser();
      const browserCookies = await cookies();
      browserCookies.delete("workspace-theme");
      browserCookies.delete("platform-theme");
      await db.user.update({
        where: { id: u.id },
        data: {
          appearance: z
            .enum(["light", "dark", "system"])
            .parse(f.get("appearance")),
        },
      });
    } else {
      const tenantId = text(f, "tenantId");
      const actionPermissions: Record<string, Permission> = {
        "branch.save": "branches.manage",
        "role.template": "roles.manage",
        "role.save": "roles.manage",
        "member.invite": "users.manage",
        "member.save": "users.manage",
        "member.revoke": "users.manage",
        "owner.transfer": "users.manage",
        "branding.save": "settings.manage",
      };
      const permission = actionPermissions[op];
      if (!permission) throw new Error("Unknown action");
      const invite = await tenantAccess(
        tenantId,
        permission,
        true,
        async (tx, ctx) => {
          if (op === "branch.save") {
            const id = String(f.get("id") ?? "");
            if (id && !ctx.role.owner && !ctx.member.branchIds.includes(id))
              throw new Error("Branch access denied");
            const data = {
              name: text(f, "name"),
              code: text(f, "code").toUpperCase(),
              phone: text(f, "phone", 0),
              address: text(f, "address", 0, 500),
              footer: text(f, "footer", 0, 1000),
            };
            if (id)
              await tx.branch.update({
                where: { tenantId_id: { tenantId, id } },
                data,
              });
            else {
              if (!ctx.role.owner)
                throw new Error("Only owners can create branches");
              if (
                (await tx.branch.count({
                  where: { tenantId, active: true },
                })) >= ctx.tenant.plan.maxBranches
              )
                throw new Error("Branch limit reached");
              await tx.branch.create({ data: { ...data, tenantId } });
            }
          } else if (op === "role.template") {
            const template = text(f, "template");
            if (
              !["Branch manager", "Cashier", "Data entry operator"].includes(
                template,
              )
            )
              throw Error("Choose a business role template");
            const name = text(f, "name");
            if (await tx.role.count({ where: { tenantId, name } }))
              throw Error(
                "A role with this name exists. Use a different name to preserve its permissions.",
              );
            await tx.role.create({
              data: { tenantId, name, permissions: presets[template] },
            });
          } else if (op === "role.save") {
            const id = String(f.get("id") ?? "");
            const selected = f.getAll("permissions").map(String);
            if (selected.some((p) => !(p in permissions)))
              throw new Error("Unknown permission");
            if (!selected.includes("dashboard.view"))
              throw new Error("Every role needs workspace overview access");
            const name = text(f, "name");
            if (name === "Owner") throw new Error("Owner is a protected role");
            if (id) {
              const r = await tx.role.findUniqueOrThrow({
                where: { tenantId_id: { tenantId, id } },
              });
              if (r.owner) throw new Error("Owner role cannot be edited");
              if (r.name in presets && name !== r.name)
                throw new Error("Preset role names cannot be changed");
              await tx.role.update({
                where: { id: r.id },
                data: { name, permissions: selected },
              });
            } else
              await tx.role.create({
                data: { tenantId, name, permissions: selected },
              });
          } else if (op === "member.invite") {
            const email = z.email().parse(f.get("email")).toLowerCase();
            if (
              await tx.membership.count({
                where: { tenantId, active: true, user: { email } },
              })
            )
              throw new Error(
                "This user is already active. Edit their membership instead.",
              );
            const role = await tx.role.findUniqueOrThrow({
              where: { tenantId_id: { tenantId, id: text(f, "roleId") } },
            });
            if (role.owner)
              throw new Error("Use ownership transfer to assign an owner");
            await rateLimit(`invite-send:${tenantId}`, 30);
            const branches = await validateBranches(tx, tenantId, f);
            const active = await tx.membership.count({
              where: { tenantId, active: true },
            });
            const pending = await tx.invitation.count({
              where: {
                tenantId,
                acceptedAt: null,
                expiresAt: { gt: new Date() },
                email: { not: email },
              },
            });
            if (active + pending >= ctx.tenant.plan.maxUsers)
              throw new Error(
                "User limit reached, including pending invitations",
              );
            const link = await invitation(
              tx,
              tenantId,
              email,
              role.id,
              branches,
            );
            await audit(tx, ctx.userId, tenantId, op, `Invited ${email}`);
            return { email, link };
          } else if (op === "member.save") {
            const m = await tx.membership.findUniqueOrThrow({
              where: { id: text(f, "id") },
            });
            if (m.tenantId !== tenantId) throw new Error("Access denied");
            const oldRole = await tx.role.findUniqueOrThrow({
              where: { id: m.roleId },
            });
            if (oldRole.owner)
              throw new Error("Use ownership transfer to change an owner");
            const role = await tx.role.findUniqueOrThrow({
              where: { tenantId_id: { tenantId, id: text(f, "roleId") } },
            });
            if (role.owner) throw new Error("Use ownership transfer");
            const active = f.get("active") === "on";
            if (
              active &&
              !m.active &&
              (await tx.membership.count({
                where: { tenantId, active: true },
              })) >= ctx.tenant.plan.maxUsers
            )
              throw new Error("User limit reached");
            await tx.membership.update({
              where: { id: m.id },
              data: {
                active,
                roleId: role.id,
                branchIds: await validateBranches(tx, tenantId, f),
              },
            });
            await tx.session.deleteMany({ where: { userId: m.userId } });
          } else if (op === "member.revoke") {
            const m = await tx.membership.findUniqueOrThrow({
              where: { id: text(f, "id") },
            });
            if (m.tenantId !== tenantId) throw new Error("Access denied");
            await tx.session.deleteMany({ where: { userId: m.userId } });
          } else if (op === "owner.transfer") {
            if (!ctx.role.owner)
              throw new Error("Only owners may transfer ownership");
            const target = await tx.membership.findUniqueOrThrow({
              where: { id: text(f, "id") },
            });
            if (
              target.tenantId !== tenantId ||
              !target.active ||
              target.id === ctx.member.id
            )
              throw new Error("Choose another active team member");
            const manager = await tx.role.findFirstOrThrow({
              where: { tenantId, name: "Branch manager" },
            });
            await tx.membership.update({
              where: { id: target.id },
              data: { roleId: ctx.role.id },
            });
            await tx.membership.update({
              where: { id: ctx.member.id },
              data: {
                roleId: manager.id,
                branchIds: (
                  await tx.branch.findMany({ where: { tenantId } })
                ).map((b) => b.id),
              },
            });
          } else if (op === "branding.save") {
            const color = text(f, "color");
            if (!validColor(color))
              throw new Error("Choose a valid six-digit color");
            const data: {
              logo?: Uint8Array<ArrayBuffer> | null;
              logoType?: string | null;
            } = {};
            const file = f.get("logo");
            if (file instanceof File && file.size) {
              if (file.size > 512000)
                throw new Error("Logo must be under 500 KB");
              const bytes = Buffer.from(await file.arrayBuffer());
              const png = bytes
                .subarray(0, 8)
                .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
              const jpeg =
                bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
              if (!png && !jpeg) throw new Error("Upload a PNG or JPEG logo");
              if (
                Number(ctx.tenant.storageUsedBytes) + bytes.length >
                ctx.tenant.plan.storageMb * 1024 * 1024
              )
                throw new Error("Storage limit reached");
              data.logo = bytes;
              data.logoType = png ? "image/png" : "image/jpeg";
            }
            if (f.get("removeLogo") === "on") {
              data.logo = null;
              data.logoType = null;
            }
            const vatEnabled = f.get("vatEnabled") === "on";
            const taxNumber = vatEnabled
              ? z
                  .string()
                  .regex(/^\d{15}$/, "Enter a 15-digit UAE TRN")
                  .parse(f.get("taxNumber"))
              : ctx.tenant.taxNumber;
            await tx.tenant.update({
              where: { id: tenantId },
              data: {
                ...data,
                vatEnabled,
                vatRevision: {
                  increment:
                    vatEnabled !== ctx.tenant.vatEnabled ||
                    taxNumber !== ctx.tenant.taxNumber
                      ? 1
                      : 0,
                },
                name: text(f, "name"),
                arabicName: text(f, "arabicName", 0),
                email: text(f, "email", 0),
                phone: text(f, "phone", 0),
                address: text(f, "address", 0, 500),
                taxNumber,
                footer: text(f, "footer", 0, 1000),
                color,
              },
            });
          }
          await audit(
            tx,
            ctx.userId,
            tenantId,
            op,
            JSON.stringify(
              Object.fromEntries(
                [...f.entries()].filter(
                  ([key, value]) =>
                    [
                      "id",
                      "name",
                      "code",
                      "roleId",
                      "email",
                      "active",
                      "branchIds",
                      "permissions",
                      "color",
                    ].includes(key) && typeof value === "string",
                ),
              ),
            ),
          );
          return null;
        },
      );
      if (invite) result = await deliver(invite.email, invite.link);
    }
    revalidatePath("/", "layout");
    return result;
  } catch (e) {
    if (e instanceof z.ZodError)
      return { error: e.issues.map((i) => i.message).join(". ") };
    if (e && typeof e === "object" && "code" in e) {
      const code = e.code;
      if (code === "P2002")
        return { error: "This name, reference, or code already exists." };
      if (code === "P2034")
        return {
          error: "Another change occurred at the same time. Please try again.",
        };
    }
    return {
      error: e instanceof Error ? e.message : "Unable to save changes.",
    };
  }
}
async function validateBranches(tx: Tx, tenantId: string, f: FormData) {
  const ids = [...new Set(f.getAll("branchIds").map(String))];
  if (!ids.length) throw new Error("Choose at least one branch");
  const count = await tx.branch.count({
    where: { tenantId, id: { in: ids }, active: true },
  });
  if (count !== ids.length) throw new Error("Invalid branch assignment");
  return ids;
}
