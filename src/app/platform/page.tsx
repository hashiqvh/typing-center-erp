import Link from "next/link";
import { requirePlatform } from "@/lib/auth";
import { scoped } from "@/lib/db";
import {
  Shell,
  Heading,
  Stats,
  Panel,
  Badge,
  Field,
  Hidden,
  money,
  dates,
  dateInput,
} from "@/components/ui";
import { Form } from "@/components/form";
import { PasswordField } from "@/components/password-field";
import { OwnerLoginSettings } from "@/components/owner-login-settings";
import { DomainSettings } from "@/components/domain-settings";
export default async function Platform({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    q?: string;
    id?: string;
    action?: string;
  }>;
}) {
  const user = await requirePlatform();
  const { tab = "overview", q = "", id, action } = await searchParams;
  const creatingTenant = tab === "tenants" && id === "new";
  const editingPlan = tab === "plans" && action === "plan";
  const recordingPayment = tab === "payments" && action === "payment";
  const showingForm = creatingTenant || editingPlan || recordingPayment;
  const data = await scoped(user.id, "", true, async (tx) => ({
    tenants: await tx.tenant.findMany({
      include: {
        plan: true,
        customDomain: true,
        memberships: {
          where: { role: { owner: true } },
          select: {
            id: true,
            active: true,
            user: { select: { name: true, email: true } },
          },
        },
        _count: {
          select: {
            branches: { where: { active: true } },
            memberships: { where: { active: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    plans: await tx.plan.findMany({ orderBy: { monthlyPrice: "asc" } }),
    payments: await tx.subscriptionPayment.findMany({
      include: { tenant: { select: { name: true } } },
      orderBy: { paidAt: "desc" },
      take: 50,
    }),
    revenue: await tx.subscriptionPayment.aggregate({ _sum: { amount: true } }),
    audits: await tx.audit.findMany({
      where: { tenantId: null },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  }));
  const links = [
    ["overview", "Overview"],
    ["tenants", "Tenants"],
    ["plans", "Plans"],
    ["payments", "Payments"],
    ["audit", "Audit log"],
  ].map(([key, label]) => ({ key, label, href: `/platform?tab=${key}` }));
  return (
    <Shell
      platform
      platformMfa={user.totpEnabled}
      name="Platform owner"
      user={user.name}
      appearance={user.appearance}
      section={tab}
      links={links}
    >
      <Heading
        eyebrow="PLATFORM MANAGEMENT"
        title={
          creatingTenant
            ? "Create tenant"
            : editingPlan
              ? "Create or update plan"
              : recordingPayment
                ? "Record subscription payment"
                : tab === "overview"
                  ? "A home for every business."
                  : tab === "tenants"
                    ? "Your tenant directory"
                    : tab === "plans"
                      ? "Plans"
                      : tab === "payments"
                        ? "Subscription payments"
                        : "Platform activity"
        }
      >
        {creatingTenant ? (
          <Link className="secondary" href="/platform?tab=tenants">
            ← Back to tenants
          </Link>
        ) : editingPlan ? (
          <Link className="secondary" href="/platform?tab=plans">
            ← Back to plans
          </Link>
        ) : recordingPayment ? (
          <Link className="secondary" href="/platform?tab=payments">
            ← Back to payments
          </Link>
        ) : tab === "plans" ? (
          <Link className="primary" href="/platform?tab=plans&action=plan">
            Create or update plan
          </Link>
        ) : tab === "payments" ? (
          <Link
            className="primary"
            href="/platform?tab=payments&action=payment"
          >
            Record payment
          </Link>
        ) : tab === "overview" || tab === "tenants" ? (
          <Link className="primary" href="/platform?tab=tenants&id=new">
            Create tenant
          </Link>
        ) : (
          <Badge>Owner console</Badge>
        )}
      </Heading>
      {!showingForm && !user.totpEnabled && (
        <div className="notice">
          Two-step verification is not enabled.{" "}
          <Link href="/mfa?enroll=1">
            <strong>Set up authenticator →</strong>
          </Link>
        </div>
      )}
      {!showingForm && (
        <Stats
          items={[
            {
              label: "Total tenants",
              value: data.tenants.length,
              note: "Businesses on your platform",
            },
            {
              label: "Active workspaces",
              value: data.tenants.filter(
                (t) => t.status === "active" && t.renewsAt > new Date(),
              ).length,
              note: "Current trials and subscriptions",
            },
            {
              label: "Active team members",
              value: data.tenants.reduce((a, t) => a + t._count.memberships, 0),
              note: "Across all businesses",
            },
            {
              label: "Recorded collections",
              value: money(Number(data.revenue._sum.amount ?? 0)),
              note: "All-time manual payments",
            },
          ]}
        />
      )}
      {!creatingTenant && (tab === "overview" || tab === "tenants") && (
        <>
          <Panel
            title="Typing centers"
            description="Manage account access and subscriptions without entering tenant operations."
          >
            <form className="search">
              <Hidden name="tab" value={tab} />
              <input
                name="q"
                aria-label="Search tenants"
                placeholder="Search by business name…"
                defaultValue={q}
              />
              <button className="secondary">Search</button>
            </form>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Business</th>
                    <th>Plan</th>
                    <th>Team / branches</th>
                    <th>Access</th>
                    <th>Renewal</th>
                    <th>Manage</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tenants
                    .filter((t) =>
                      t.name.toLowerCase().includes(q.toLowerCase()),
                    )
                    .map((t) => (
                      <tr key={t.id}>
                        <td>
                          <strong>{t.name}</strong>
                        </td>
                        <td>{t.plan.name}</td>
                        <td>
                          {t._count.memberships} / {t._count.branches}
                        </td>
                        <td>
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
                                ? "Expired"
                                : t.subscription === "trial"
                                  ? "Trial"
                                  : "Active"}
                          </Badge>
                        </td>
                        <td>{dates(t.renewsAt)}</td>
                        <td>
                          <a href={`#tenant-${t.id}`}>Manage →</a>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {!data.tenants.length && (
                <div className="empty">
                  Your first typing center starts here. Select Create tenant to
                  get started.
                </div>
              )}
            </div>
          </Panel>
          {data.tenants.map((t) => (
            <details className="panel" id={`tenant-${t.id}`} key={t.id}>
              <summary>
                {t.name}{" "}
                <span className="muted">
                  Manage subscription and owner login
                </span>
              </summary>
              <DomainSettings tenantId={t.id} domain={t.customDomain} />
              <Form className="grid-form">
                <Hidden name="op" value="platform.subscription" />
                <Hidden name="tenantId" value={t.id} />
                <label className="field">
                  Plan
                  <select
                    aria-label="Plan"
                    name="planId"
                    defaultValue={t.planId}
                  >
                    {data.plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Account status
                  <select
                    aria-label="Account status"
                    name="status"
                    defaultValue={t.status}
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </label>
                <label className="field">
                  Subscription
                  <select
                    aria-label="Subscription"
                    name="subscription"
                    defaultValue={t.subscription}
                  >
                    <option value="trial">Trial</option>
                    <option value="paid">Paid</option>
                  </select>
                </label>
                <Field
                  label="Renewal date"
                  name="renewsAt"
                  type="date"
                  value={dateInput(t.renewsAt)}
                />
              </Form>
              <OwnerLoginSettings
                tenantId={t.id}
                owners={t.memberships}
                status={t.status}
              />
            </details>
          ))}
        </>
      )}
      {creatingTenant && (
        <Panel
          title="Create a tenant"
          description="We’ll create its main branch, preset roles, and owner login. Add an optional domain now, then verify its DNS in tenant management."
        >
          <Form label="Create tenant" className="grid-form">
            <Hidden name="op" value="platform.tenant" />
            <Field label="Business name" name="name" />
            <Field
              label="Custom domain (optional)"
              name="customDomain"
              required={false}
            />
            <Field label="Owner name" name="ownerName" />
            <Field label="Owner email" name="email" type="email" />
            <PasswordField />
            <label className="field">
              Plan
              <select aria-label="Plan" name="planId" required>
                {data.plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label="Trial ends"
              name="renewsAt"
              type="date"
              value={dateInput(new Date(Date.now() + 14 * 86400000))}
            />
          </Form>
        </Panel>
      )}
      {editingPlan && (
        <Panel
          title="Create or update a plan"
          description="Using an existing plan name updates its limits and price. Review usage before reducing limits."
        >
          <Form className="grid-form">
            <Hidden name="op" value="platform.plan" />
            <Field label="Plan name" name="name" />
            <Field
              label="Monthly price (AED)"
              name="price"
              type="number"
              min={0}
            />
            <Field label="Branches" name="maxBranches" type="number" min={1} />
            <Field label="Active users" name="maxUsers" type="number" min={1} />
            <Field
              label="Storage (MB)"
              name="storageMb"
              type="number"
              min={1}
            />
          </Form>
        </Panel>
      )}
      {recordingPayment && (
        <Panel
          title="Record subscription payment"
          description="Recording a payment does not automatically change the renewal date. Update it in Tenants."
        >
          <Form className="grid-form" label="Record payment">
            <Hidden name="op" value="platform.payment" />
            <label className="field">
              Tenant
              <select aria-label="Tenant" name="tenantId" required>
                {data.tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <Field label="Amount (AED)" name="amount" type="number" min={1} />
            <Field label="Unique payment reference" name="reference" />
            <Field
              label="Payment date"
              name="paidAt"
              type="date"
              value={dateInput(new Date())}
            />
          </Form>
        </Panel>
      )}
      {tab === "plans" && !showingForm && (
        <>
          <div className="plan-grid">
            {data.plans.map((p) => (
              <Panel
                key={p.id}
                title={p.name}
                description={`${money(Number(p.monthlyPrice))} / month`}
              >
                <p>
                  {p.maxBranches} branches · {p.maxUsers} users
                </p>
                <p>{p.storageMb} MB storage</p>
              </Panel>
            ))}
          </div>
        </>
      )}
      {tab === "payments" && !showingForm && (
        <Panel title="Recent subscription payments">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Reference</th>
                  <th>Amount</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{p.tenant.name}</td>
                    <td>{p.reference}</td>
                    <td>{money(Number(p.amount))}</td>
                    <td>{dates(p.paidAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      {tab === "audit" && (
        <Panel
          title="Platform audit trail"
          description="The latest 100 administrative events."
        >
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Details</th>
                  <th>Actor</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {data.audits.map((a) => (
                  <tr key={a.id}>
                    <td>{a.action}</td>
                    <td>{a.detail}</td>
                    <td>
                      <code>{a.actorId}</code>
                    </td>
                    <td>{dates(a.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      <p className="muted">
        Tenant customer records and operational documents are not accessible
        from this portal. <Link href="/workspaces">Workspace access</Link>
      </p>
    </Shell>
  );
}
