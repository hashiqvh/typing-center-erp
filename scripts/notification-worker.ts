import "dotenv/config";
import { getObject } from "../src/lib/storage";
import nodemailer from "nodemailer";
import { db, scoped } from "../src/lib/db";
import { can } from "../src/lib/permissions";
import { checkBranch, checkJob, permitted } from "../src/lib/operation-access";
import {
  scheduleReminders,
  notificationStillValid,
} from "../src/lib/notifications";
import { loadPrintDocument } from "../src/lib/print-document";
import { renderPdf } from "../src/lib/pdf";
import type { TenantContext } from "../src/lib/auth";
const [tenantId, userId] = process.argv.slice(2);
if (!tenantId || !userId)
  throw Error("Usage: npm run notifications:work -- TENANT_ID OWNER_USER_ID");
if (!process.env.SMTP_URL || !process.env.MAIL_FROM)
  throw Error(
    "Configure SMTP_URL and MAIL_FROM before dispatching notifications",
  );
async function context(
  tx: Parameters<Parameters<typeof scoped>[3]>[0],
): Promise<TenantContext> {
  const member = await tx.membership.findUniqueOrThrow({
    where: { tenantId_userId: { tenantId, userId } },
    include: { role: true },
  });
  const tenant = await tx.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    include: { plan: true },
  });
  if (
    !member.active ||
    !member.role.owner ||
    tenant.status !== "active" ||
    tenant.renewsAt < new Date()
  )
    throw Error("An active business owner and subscription are required");
  return { member, role: member.role, tenant, userId };
}
const transport = nodemailer.createTransport(process.env.SMTP_URL);
try {
  await scoped(userId, tenantId, false, async (tx) =>
    scheduleReminders(tx, await context(tx)),
  );
  for (let count = 0; count < 50; count++) {
    const item = await scoped(userId, tenantId, false, async (tx) => {
      await context(tx);
      const n = await tx.notification.findFirst({
        where: { tenantId, status: "queued", scheduledAt: { lte: new Date() } },
        orderBy: { createdAt: "asc" },
      });
      if (!n) return null;
      const member = await tx.membership.findUnique({
        where: { tenantId_userId: { tenantId, userId: n.actorId } },
        include: { role: true },
      });
      if (
        !member?.active ||
        !(
          can(member.role, "notifications.send") ||
          (n.automatic &&
            n.dedupeKey.startsWith("job-status:") &&
            can(member.role, "jobs.manage"))
        ) ||
        (!member.role.owner && !member.branchIds.includes(n.branchId))
      ) {
        await tx.notification.update({
          where: { id: n.id },
          data: { status: "suppressed", error: "Sender access was revoked" },
        });
        return { skip: true } as const;
      }
      const ctx = {
        ...(await context(tx)),
        member,
        role: member.role,
        userId: n.actorId,
      };
      try {
        await checkBranch(tx, ctx, n.branchId);
        if (!(await notificationStillValid(tx, ctx, n))) {
          await tx.notification.update({
            where: { id: n.id },
            data: {
              status: "suppressed",
              error: "Record no longer requires this message",
            },
          });
          return { skip: true } as const;
        }
        const docs = [];
        const assets = [];
        for (const a of n.attachments as { kind: string; id: string }[])
          if (a.kind === "asset") {
            permitted(ctx, "documents.view");
            const asset = await tx.asset.findFirstOrThrow({
              where: { tenantId, id: a.id, customerId: n.customerId },
            });
            if (asset.jobId) await checkJob(tx, ctx, asset.jobId);
            assets.push(asset);
          } else docs.push(await loadPrintDocument(tx, ctx, a.kind, a.id));
        await tx.notification.update({
          where: { id: n.id },
          data: { status: "sending", attempts: { increment: 1 } },
        });
        return { skip: false, n, docs, assets } as const;
      } catch (error) {
        // Retry transaction failures at the process level, never swallow SQL errors.
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code !== "P2025"
        )
          throw error;
        await tx.notification.update({
          where: { id: n.id },
          data: {
            status: "suppressed",
            error: "Related record or attachment is no longer accessible",
          },
        });
        return { skip: true } as const;
      }
    });
    if (!item) break;
    if (item.skip) continue;
    try {
      const attachments = [];
      for (const doc of item.docs)
        attachments.push({
          filename: `${doc.number}.pdf`,
          content: await renderPdf(doc),
        });
      for (const asset of item.assets)
        attachments.push({
          filename: asset.name,
          content: await getObject(asset.storageKey),
        });
      await transport.sendMail({
        from: process.env.MAIL_FROM,
        to: item.n.recipient,
        subject: item.n.subject,
        text: item.n.body,
        attachments,
      });
      await scoped(userId, tenantId, false, (tx) =>
        tx.notification.update({
          where: { id: item.n.id },
          data: { status: "sent", sentAt: new Date(), error: "" },
        }),
      );
    } catch (e) {
      // Do not automatically resend ambiguous SMTP failures: the provider may have accepted it.
      await scoped(userId, tenantId, false, (tx) =>
        tx.notification.update({
          where: { id: item.n.id },
          data: {
            status: "failed",
            error: (e instanceof Error ? e.message : "Delivery failed").slice(
              0,
              500,
            ),
          },
        }),
      );
    }
  }
} finally {
  await db.$disconnect();
  transport.close();
}
