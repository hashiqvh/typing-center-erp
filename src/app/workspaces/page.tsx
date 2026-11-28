import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { scoped } from "@/lib/db";
import { Heading, Badge } from "@/components/ui";
import { logout } from "../auth-actions";
import { requestDomain } from "@/lib/request-domain";
export default async function Workspaces() {
  const u = await requireUser();
  const domain = await requestDomain();
  if (domain) redirect(`/t/${domain.tenantId}/overview`);
  if (u.platform) redirect("/platform");
  const memberships = await scoped(u.id, "", false, (tx) =>
    tx.membership.findMany({ where: { userId: u.id, active: true } }),
  );
  const tenants = await Promise.all(
    memberships.map((m) =>
      scoped(u.id, m.tenantId, false, (tx) =>
        tx.tenant.findUniqueOrThrow({
          where: { id: m.tenantId },
          select: { id: true, name: true, status: true, renewsAt: true },
        }),
      ),
    ),
  );
  if (tenants.length === 1) redirect(`/t/${tenants[0].id}/overview`);
  return (
    <main id="main-content" className="workspace-picker">
      <Heading
        eyebrow="COUNTER ERP"
        title={`Hello, ${u.name.split(" ")[0]}.`}
        description="Choose the business you’d like to work in."
      />
      <div className="picker-grid">
        {tenants.map((t) => (
          <Link
            className="panel workspace-choice"
            key={t.id}
            href={`/t/${t.id}/overview`}
          >
            <span className="mark">{t.name[0]}</span>
            <h2>{t.name}</h2>
            <Badge
              tone={
                t.status === "suspended"
                  ? "red"
                  : t.renewsAt < new Date()
                    ? "amber"
                    : "green"
              }
            >
              {t.status === "suspended"
                ? "Suspended"
                : t.renewsAt < new Date()
                  ? "Read-only"
                  : "Open business →"}
            </Badge>
          </Link>
        ))}
      </div>
      {!tenants.length && (
        <p className="notice">
          No active memberships. Ask your business owner for an invitation.
        </p>
      )}
      <form action={logout}>
        <button className="secondary">Sign out</button>
      </form>
    </main>
  );
}
