import { PettyCashPage } from "@/components/petty-cash-page";
import { ReportsPage } from "@/components/reports-page";
import { NotificationsPage } from "@/components/notifications-page";
import { BlueprintSettings } from "@/components/blueprint-settings";
import { cookies } from "next/headers";
import { BankDetailsPage } from "@/components/bank-details-page";
import { ServiceSettingsPage } from "@/components/service-settings-page";
import { FinanceOverview } from "@/components/finance-overview";
import { EmployeesPage } from "@/components/employees-page";
import { FinancePage } from "@/components/finance-page";
import { financeSections } from "@/lib/navigation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { tenantAccess, requireUser } from "@/lib/auth";
import { can, permissions, type Permission, writable } from "@/lib/permissions";
import {
  Shell,
  Heading,
  Stats,
  Panel,
  Badge,
  Field,
  Hidden,
  dates,
  dateInput,
  money,
} from "@/components/ui";
import { Form } from "@/components/form";
import {
  sections,
  operationalSections,
  workspaceLinks,
} from "@/lib/navigation";
import { OperationsPage } from "@/components/operations-page";
export default async function Workspace({
  params,
  searchParams,
}: {
  params: Promise<{ tenantId: string; section: string }>;
  searchParams: Promise<{
    from?: string;
    to?: string;
    employee?: string;
    documentId?: string;
    serviceId?: string;
    id?: string;
    edit?: string;
    company?: string;
    category?: string;
    date?: string;
    q?: string;
    status?: string;
    branch?: string;
    page?: string;
  }>;
}) {
  const { tenantId, section } = await params;
  const query = await searchParams;
  if (query.branch === undefined) {
    const selected = (await cookies()).get(`branch-${tenantId}`)?.value;
    if (selected)
      query.branch = await tenantAccess(
        tenantId,
        "dashboard.view",
        false,
        async (tx, ctx) =>
          (
            await tx.branch.findFirst({
              where: {
                id: selected,
                tenantId,
                active: true,
                ...(!ctx.role.owner
                  ? { id: { equals: selected, in: ctx.member.branchIds } }
                  : {}),
              },
            })
          )?.id,
      );
  }
  if (["service-pricing", "application-workflows"].includes(section))
    return <BlueprintSettings tenantId={tenantId} section={section} />;
  if (section === "petty-cash") return <PettyCashPage tenantId={tenantId} />;
  if (section === "reports")
    return <ReportsPage tenantId={tenantId} query={query} />;
  if (section === "notifications")
    return <NotificationsPage tenantId={tenantId} />;
  if (section === "bank-details")
    return <BankDetailsPage tenantId={tenantId} id={query.id} />;
  if (["service-categories", "service-locations"].includes(section))
    return <ServiceSettingsPage tenantId={tenantId} section={section} />;
  if (section === "employees")
    return (
      <EmployeesPage
        tenantId={tenantId}
        id={query.id}
        edit={query.edit}
        documentId={query.documentId}
        branchId={query.branch}
      />
    );
  if (financeSections.includes(section))
    return <FinancePage tenantId={tenantId} section={section} query={query} />;
  if (operationalSections.includes(section))
    return (
      <OperationsPage tenantId={tenantId} section={section} query={query} />
    );
  const selected = sections.find((s) => s.key === section);
  if (!selected) notFound();
  const user = await requireUser();
  const data = await tenantAccess(
    tenantId,
    selected.permission,
    false,
    async (tx, ctx) => ({
      ...ctx,
      branches: await tx.branch.findMany({
        where: {
          tenantId,
          ...(!ctx.role.owner ? { id: { in: ctx.member.branchIds } } : {}),
        },
        orderBy: { createdAt: "asc" },
      }),
      members: can(ctx.role, "users.manage")
        ? await tx.membership.findMany({
            where: { tenantId },
            include: {
              user: { select: { name: true, email: true } },
              role: true,
            },
            orderBy: { createdAt: "asc" },
          })
        : [],
      roles:
        can(ctx.role, "roles.manage") || can(ctx.role, "users.manage")
          ? await tx.role.findMany({
              where: { tenantId },
              orderBy: { name: "asc" },
            })
          : [],
      invites: can(ctx.role, "users.manage")
        ? await tx.invitation.findMany({
            where: {
              tenantId,
              acceptedAt: null,
              expiresAt: { gt: new Date() },
            },
            include: { role: true },
          })
        : [],
      audits:
        section === "audit"
          ? await tx.audit.findMany({
              where: { tenantId },
              orderBy: { createdAt: "desc" },
              take: 100,
            })
          : [],
      payments:
        section === "subscription"
          ? await tx.subscriptionPayment.findMany({
              where: { tenantId },
              orderBy: { paidAt: "desc" },
            })
          : [],
      memberCount: ctx.role.owner
        ? await tx.membership.count({ where: { tenantId, active: true } })
        : 0,
    }),
  );
  const t = data.tenant,
    editable = writable(t);
  const links = workspaceLinks(tenantId, data.role);
  const op = (value: string) => (
    <>
      <Hidden name="op" value={value} />
      <Hidden name="tenantId" value={tenantId} />
    </>
  );
  const branchChecks = (ids: string[] = []) => (
    <div className="field full">
      Branch access
      <div className="checks">
        {data.branches.map((b) => (
          <label key={b.id}>
            <input
              type="checkbox"
              name="branchIds"
              value={b.id}
              defaultChecked={ids.includes(b.id)}
            />
            {b.name}
          </label>
        ))}
      </div>
    </div>
  );
  const roleSelect = (id?: string) => (
    <label className="field">
      Role
      <select aria-label="Role" name="roleId" defaultValue={id} required>
        {data.roles
          .filter((r) => !r.owner)
          .map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
      </select>
    </label>
  );
  const branchFields = (b?: (typeof data.branches)[number]) => (
    <>
      <Field label="Branch name" name="name" value={b?.name} />
      <Field label="Branch code" name="code" value={b?.code} />
      <Field label="Phone" name="phone" value={b?.phone} required={false} />
      <Field
        label="Address"
        name="address"
        value={b?.address}
        required={false}
      />
      <Field
        label="Document footer"
        name="footer"
        value={b?.footer}
        required={false}
      />
    </>
  );
  return (
    <Shell
      name={t.name}
      user={user.name}
      appearance={user.appearance}
      section={section}
      links={links}
      color={t.color}
      logo={t.logo ? `/t/${tenantId}/logo` : undefined}
    >
      <Heading
        eyebrow={`${t.name.toUpperCase()} / WORKSPACE`}
        title={
          section === "overview"
            ? `Welcome back, ${user.name.split(" ")[0]}.`
            : selected.label
        }
      >
        <Badge>{data.role.name}</Badge>
      </Heading>
      {!editable && (
        <p className="notice warning">
          Your subscription has expired. This workspace is read-only. Contact
          the platform owner to renew.
        </p>
      )}
      {section === "overview" && (
        <FinanceOverview tenantId={tenantId} branchId={query.branch} />
      )}
      {section === "branches" && (
        <>
          <div className="plan-grid">
            {data.branches.map((b) => (
              <Panel title={b.name} description={b.code} key={b.id}>
                <p>{b.address || "No address added yet"}</p>
                <p>{b.phone || "No phone added yet"}</p>
                {can(data.role, "branches.manage") && (
                  <details>
                    <summary>Edit branch</summary>
                    <Form disabled={!editable} className="grid-form">
                      {op("branch.save")}
                      <Hidden name="id" value={b.id} />
                      {branchFields(b)}
                    </Form>
                  </details>
                )}
              </Panel>
            ))}
          </div>
          {data.role.owner && (
            <Panel
              title="Add a branch"
              description={`${data.branches.length} of ${t.plan.maxBranches} branches used.`}
            >
              <Form
                disabled={!editable}
                className="grid-form"
                label="Create branch"
              >
                {op("branch.save")}
                {branchFields()}
              </Form>
            </Panel>
          )}
        </>
      )}
      {section === "team" && (
        <>
          <Panel
            title="Your team"
            description="Changing a member’s access revokes their sessions. Owner changes require ownership transfer."
          >
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Branch access</th>
                  </tr>
                </thead>
                <tbody>
                  {data.members.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <strong>{m.user.name}</strong>
                        <small>{m.user.email}</small>
                      </td>
                      <td>{m.role.name}</td>
                      <td>
                        <Badge tone={m.active ? "green" : "neutral"}>
                          {m.active ? "Active" : "Inactive"}
                        </Badge>
                      </td>
                      <td>
                        {m.role.owner
                          ? "All branches"
                          : data.branches
                              .filter((b) => m.branchIds.includes(b.id))
                              .map((b) => b.name)
                              .join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel
            title="Invite a team member"
            description="Invitations expire after 7 days. Resending replaces the previous invitation."
          >
            <Form
              className="grid-form"
              disabled={!editable}
              label="Send invitation"
            >
              {op("member.invite")}
              <Field label="Email address" name="email" type="email" />
              {roleSelect()}
              {branchChecks()}
            </Form>
            {data.invites.length > 0 && (
              <div className="pending">
                <h3>Pending invitations</h3>
                {data.invites.map((i) => (
                  <p key={i.id}>
                    {i.email} · {i.role.name} · expires {dates(i.expiresAt)}
                  </p>
                ))}
              </div>
            )}
          </Panel>
          {data.members.map((m) => (
            <details className="panel" key={m.id}>
              <summary>
                {m.user.name}
                <span className="muted"> Manage access</span>
              </summary>
              {!m.role.owner && (
                <Form disabled={!editable} className="grid-form">
                  {op("member.save")}
                  <Hidden name="id" value={m.id} />
                  {roleSelect(m.roleId)}
                  {branchChecks(m.branchIds)}
                  <label className="check">
                    <input
                      name="active"
                      type="checkbox"
                      defaultChecked={m.active}
                    />
                    Active membership
                  </label>
                </Form>
              )}
              <Form disabled={!editable} label="Revoke all sessions">
                {op("member.revoke")}
                <Hidden name="id" value={m.id} />
              </Form>
              {data.role.owner && !m.role.owner && m.active && (
                <details>
                  <summary>Transfer ownership to this member</summary>
                  <p>
                    You will become a branch manager. This member will control
                    all business settings.
                  </p>
                  <Form disabled={!editable} label="Transfer ownership">
                    {op("owner.transfer")}
                    <Hidden name="id" value={m.id} />
                  </Form>
                </details>
              )}
            </details>
          ))}
        </>
      )}
      {section === "roles" && (
        <>
          <Panel
            title="Access that fits your team"
            description="Permissions combine with assigned branches. Expense approvals and daily closing are available. Commission preparation activates in milestone 4."
          >
            <div className="role-list">
              {data.roles.map((r) => (
                <details key={r.id}>
                  <summary>
                    <strong>{r.name}</strong>
                    <Badge tone={r.owner ? "green" : "neutral"}>
                      {r.owner
                        ? "Protected owner"
                        : `${r.permissions.length} permissions`}
                    </Badge>
                  </summary>
                  {r.owner ? (
                    <p>
                      Owner has all tenant permissions. Use ownership transfer
                      to change the owner.
                    </p>
                  ) : (
                    <Form disabled={!editable}>
                      {op("role.save")}
                      <Hidden name="id" value={r.id} />
                      <Field label="Role name" name="name" value={r.name} />
                      <div className="permissions">
                        {Object.entries(permissions).map(([key, label]) => (
                          <label key={key}>
                            <input
                              type="checkbox"
                              name="permissions"
                              value={key}
                              defaultChecked={r.permissions.includes(key)}
                            />
                            {label}
                          </label>
                        ))}
                      </div>
                    </Form>
                  )}
                </details>
              ))}
            </div>
          </Panel>
          <Panel
            title="Create from a role template"
            description="Existing roles and staff assignments are preserved."
          >
            <Form className="grid-form" label="Create role">
              {op("role.template")}
              <label className="field">
                Template
                <select name="template">
                  <option>Data entry operator</option>
                  <option>Cashier</option>
                  <option>Branch manager</option>
                </select>
              </label>
              <Field label="New role name" name="name" />
            </Form>
          </Panel>
          <Panel title="Create a custom role">
            <Form disabled={!editable} label="Create role">
              {op("role.save")}
              <Field label="Role name" name="name" />
              <div className="permissions">
                {Object.entries(permissions).map(([key, label]) => (
                  <label key={key}>
                    <input type="checkbox" name="permissions" value={key} />
                    {label}
                  </label>
                ))}
              </div>
            </Form>
          </Panel>
        </>
      )}
      {section === "branding" && (
        <>
          <Panel
            title="Company identity"
            description="Your company information will be used on future customer-facing documents."
          >
            <Form disabled={!editable} className="grid-form">
              {op("branding.save")}
              <Field
                label="Business name (English)"
                name="name"
                value={t.name}
              />
              <Field
                label="Business name (Arabic)"
                name="arabicName"
                value={t.arabicName}
                required={false}
              />
              <Field
                label="Email"
                name="email"
                value={t.email}
                type="email"
                required={false}
              />
              <Field
                label="Phone"
                name="phone"
                value={t.phone}
                required={false}
              />
              <Field
                label="Address"
                name="address"
                value={t.address}
                required={false}
              />
              <Field
                label="Tax registration number"
                name="taxNumber"
                value={t.taxNumber}
                required={false}
              />
              <Field
                label="Document footer & terms"
                name="footer"
                value={t.footer}
                required={false}
              />
              <label className="field">
                Brand color
                <input
                  name="color"
                  type="color"
                  defaultValue={t.color}
                  list="brand-colors"
                />
                <datalist id="brand-colors">
                  <option>#34363a</option>
                  <option>#1d4ed8</option>
                  <option>#6d28d9</option>
                  <option>#9a3412</option>
                </datalist>
              </label>
              <label className="field">
                Company logo (PNG/JPEG, max. 500 KB)
                <input type="file" name="logo" accept="image/png,image/jpeg" />
              </label>
              {t.logo && (
                <label className="check">
                  <input type="checkbox" name="removeLogo" />
                  Remove current logo
                </label>
              )}
            </Form>
          </Panel>
        </>
      )}
      {section === "branding" && (
        <Panel
          title="Your appearance"
          description="This preference follows your account across workspaces."
        >
          <Form label="Update appearance">
            <Hidden name="op" value="appearance" />
            <label className="field">
              Theme
              <select
                aria-label="Theme"
                name="appearance"
                defaultValue={user.appearance}
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
          </Form>
        </Panel>
      )}
      {section === "subscription" && (
        <>
          <Stats
            items={[
              {
                label: "Plan",
                value: t.plan.name,
                note: `${money(Number(t.plan.monthlyPrice))} / month`,
              },
              {
                label: "Branch allowance",
                value: t.plan.maxBranches,
                note: `${data.branches.length} accessible branches`,
              },
              {
                label: "User allowance",
                value: t.plan.maxUsers,
                note: `${data.memberCount} active members`,
              },
              {
                label: "Storage allowance",
                value: `${t.plan.storageMb} MB`,
                note: `${((Number(t.storageUsedBytes) + (t.logo?.length ?? 0)) / 1024).toFixed(1)} KB currently used`,
              },
            ]}
          />
          <Panel title="Subscription details">
            <dl>
              <dt>Status</dt>
              <dd>{editable ? t.subscription : "Expired — read-only"}</dd>
              <dt>Renewal date</dt>
              <dd>{dates(t.renewsAt)}</dd>
            </dl>
            <p>
              Contact your platform administrator to renew, upgrade, or arrange
              payment.
            </p>
            {can(data.role, "data.export") && (
              <a className="secondary" href={`/t/${tenantId}/export`}>
                Export workspace configuration
              </a>
            )}
          </Panel>
          <Panel title="Payment history">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Reference</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {data.payments.map((p) => (
                    <tr key={p.id}>
                      <td>{dates(p.paidAt)}</td>
                      <td>{p.reference}</td>
                      <td>{money(Number(p.amount))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.payments.length && (
                <p className="empty">No subscription payments recorded yet.</p>
              )}
            </div>
          </Panel>
        </>
      )}
      {section === "audit" && (
        <Panel
          title="Workspace activity"
          description="The latest 100 changes to your workspace configuration."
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
            {!data.audits.length && (
              <p className="empty">
                Changes to your workspace will appear here.
              </p>
            )}
          </div>
        </Panel>
      )}
    </Shell>
  );
}
