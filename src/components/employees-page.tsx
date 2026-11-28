import { EmployeeLoginPanel } from "./employee-login-panel";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { tenantAccess, requireUser } from "@/lib/auth";
import { branchWhere, checkBranch } from "@/lib/operation-access";
import { workspaceLinks } from "@/lib/navigation";
import { can, writable } from "@/lib/permissions";
import { today } from "@/lib/finance-ledger";
import { operate } from "@/app/operations-actions";
import { Shell, Heading, Panel, Field, Hidden, Badge } from "./ui";
import { Form } from "./form";
import { EmployeeDocumentFields } from "./employee-document-fields";
const labels: Record<string, string> = {
  passport: "Passport",
  emirates_id: "Emirates ID",
  visa: "Visa",
  labour_card: "Labour card",
  insurance: "Insurance",
  other: "Other document",
};
export async function EmployeesPage({
  tenantId,
  id,
  edit,
  documentId,
  branchId,
}: {
  tenantId: string;
  id?: string;
  edit?: string;
  documentId?: string;
  branchId?: string;
}) {
  const user = await requireUser(),
    creating = id === "new",
    base = `/t/${tenantId}/employees`;
  const d = await tenantAccess(
    tenantId,
    "employees.manage",
    false,
    async (tx, ctx) => {
      if (branchId) await checkBranch(tx, ctx, branchId);
      const rows = await tx.employee.findMany({
        where: {
          tenantId,
          ...branchWhere(ctx),
          ...(branchId ? { branchId } : {}),
        },
        orderBy: { name: "asc" },
      });
      const selected =
        id && !creating
          ? await tx.employee.findUniqueOrThrow({
              where: { tenantId_id: { tenantId, id } },
            })
          : null;
      if (selected) await checkBranch(tx, ctx, selected.branchId);
      const documents = selected
        ? await tx.employeeDocument.findMany({
            where: { tenantId, employeeId: selected.id },
            orderBy: [{ kind: "asc" }, { expiresOn: "desc" }],
          })
        : [];
      if (documentId && !documents.some((doc) => doc.id === documentId))
        throw new Error("Document not found");
      const branches = await tx.branch.findMany({
        where: {
          tenantId,
          active: true,
          ...(!ctx.role.owner ? { id: { in: ctx.member.branchIds } } : {}),
        },
      });
      const members = can(ctx.role, "users.manage")
        ? await tx.membership.findMany({
            where: { tenantId, role: { owner: false } },
            include: {
              user: { select: { id: true, name: true, email: true } },
              role: true,
            },
          })
        : [];
      const roles = can(ctx.role, "users.manage")
        ? await tx.role.findMany({
            where: { tenantId, owner: false },
            orderBy: { name: "asc" },
          })
        : [];
      const linkedEmployees = can(ctx.role, "users.manage")
        ? await tx.employee.findMany({
            where: { tenantId, userId: { not: null } },
            select: { id: true, userId: true },
          })
        : [];
      const availableMembers = members.filter(
        (m) =>
          (ctx.role.owner ||
            m.branchIds.every((b) => ctx.member.branchIds.includes(b))) &&
          !linkedEmployees.some(
            (e) => e.userId === m.userId && e.id !== selected?.id,
          ),
      );
      return {
        ctx,
        rows,
        selected,
        documents,
        branches,
        members: availableMembers,
        roles,
      };
    },
  );
  const e = d.selected,
    editable = writable(d.ctx.tenant),
    doc = d.documents.find((v) => v.id === documentId);
  const fields = (op: string, recordId?: string) => (
    <>
      <Hidden name="tenantId" value={tenantId} />
      <Hidden name="op" value={op} />
      <Hidden name="requestKey" value={randomUUID()} />
      {recordId && <Hidden name="id" value={recordId} />}
    </>
  );
  return (
    <Shell
      name={d.ctx.tenant.name}
      user={user.name}
      section="employees"
      links={workspaceLinks(tenantId, d.ctx.role)}
      color={d.ctx.tenant.color}
      appearance={user.appearance}
    >
      <Heading
        eyebrow="YOUR TEAM"
        title={creating ? "Add employee" : e ? e.name : "Employees"}
      >
        {!id && editable && (
          <Link className="primary" href={`${base}?id=new`}>
            Add employee
          </Link>
        )}
        {id && (
          <Link className="secondary" href={base}>
            Back to employees
          </Link>
        )}
        {e && edit !== "1" && editable && (
          <Link className="primary" href={`${base}?id=${e.id}&edit=1`}>
            Edit basic details
          </Link>
        )}
      </Heading>
      {!id && d.members.length > 0 && (
        <p className="muted">
          {d.members.length} existing staff login(s) can be linked from an
          employee’s Login & permissions section.
        </p>
      )}
      {!id && (
        <Panel title="Employee directory" className="records-panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Staff number</th>
                  <th>Job title</th>
                  <th>Branch</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {d.rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link href={`${base}?id=${r.id}`}>{r.name}</Link>
                    </td>
                    <td>{r.staffNumber}</td>
                    <td>{r.jobTitle}</td>
                    <td>{d.branches.find((b) => b.id === r.branchId)?.name}</td>
                    <td>{r.active ? "Active" : "Inactive"}</td>
                  </tr>
                ))}
                {!d.rows.length && (
                  <tr>
                    <td colSpan={5} className="empty">
                      No employees yet. Add your first employee.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      {(creating || (e && edit === "1")) && (
        <Panel
          title="Basic details"
          description={
            creating
              ? "Start with basic details. Set up login access and add documents after saving."
              : undefined
          }
        >
          <Form
            action={operate}
            label="Save employee"
            className="grid-form"
            disabled={!editable}
          >
            {fields("employee.save", e?.id)}
            <Field name="name" label="Employee name" value={e?.name} />
            <Field
              name="staffNumber"
              label="Staff number"
              value={e?.staffNumber}
            />
            <Field name="jobTitle" label="Job title" value={e?.jobTitle} />
            <Field
              name="phone"
              label="Phone"
              required={false}
              value={e?.phone}
            />
            <Field
              name="email"
              label="Email (optional)"
              type="email"
              required={false}
              value={e?.email}
            />
            <Field
              name="joinedOn"
              label="Joining date"
              type="date"
              required={false}
              value={e?.joinedOn ?? ""}
            />
            <label className="field">
              Branch
              <select
                aria-label="Branch"
                name="branchId"
                defaultValue={e?.branchId ?? branchId ?? d.branches[0]?.id}
                required
              >
                {d.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            {e ? (
              <>
                <label className="field">
                  Employment status
                  <select
                    aria-label="Employment status"
                    name="employmentStatus"
                    defaultValue={e.employmentStatus}
                  >
                    <option value="unspecified">Not specified</option>
                    <option value="probation">Probation</option>
                    <option value="permanent">Permanent</option>
                    <option value="contract">Contract</option>
                  </select>
                </label>
                <Field
                  name="probationEndsOn"
                  label="Probation end date"
                  type="date"
                  required={false}
                  value={e.probationEndsOn ?? ""}
                />
                <label className="field">
                  Status
                  <select name="active" defaultValue={String(e.active)}>
                    <option value="true">Active</option>
                    <option value="false">Inactive</option>
                  </select>
                </label>
                <Hidden name="userId" value={e.userId ?? ""} />
              </>
            ) : (
              <>
                <Hidden name="active" value="true" />
                <Hidden name="userId" value="" />
              </>
            )}
            <Field
              name="notes"
              label="Notes (optional)"
              required={false}
              value={e?.notes}
            />
          </Form>
        </Panel>
      )}
      {e && edit !== "1" && (
        <>
          <Panel title="Basic details">
            <dl className="service-summary">
              {[
                ["Staff number", e.staffNumber],
                ["Job title", e.jobTitle],
                ["Branch", d.branches.find((b) => b.id === e.branchId)?.name],
                ["Phone", e.phone],
                ["Email", e.email],
                ["Joining date", e.joinedOn],
                [
                  "Employment status",
                  e.employmentStatus === "unspecified"
                    ? "Not specified"
                    : e.employmentStatus,
                ],
                ["Probation end date", e.probationEndsOn],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value || "—"}</dd>
                </div>
              ))}
            </dl>
            {e.notes && <p>{e.notes}</p>}
          </Panel>
          {can(d.ctx.role, "users.manage") && (
            <EmployeeLoginPanel
              tenantId={tenantId}
              employee={e}
              members={d.members}
              roles={d.roles}
              branches={d.branches}
              editable={editable}
            />
          )}
          <Panel
            title="Documents & expiry dates"
            description="Keep passport, Emirates ID, visa, labour card and insurance details here. Add renewed documents as new entries to retain history."
          >
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Number</th>
                    <th>Authority / insurer</th>
                    <th>Issue date</th>
                    <th>Expiry</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {d.documents.map((v) => (
                    <tr key={v.id}>
                      <td>
                        {labels[v.kind]}
                        {v.visaType && <small>{v.visaType} visa</small>}
                      </td>
                      <td>{v.number}</td>
                      <td>{v.issuer || "—"}</td>
                      <td>{v.issuedOn || "—"}</td>
                      <td>
                        {v.expiresOn || "—"}{" "}
                        {v.expiresOn && v.expiresOn < today() && (
                          <Badge tone="red">Expired</Badge>
                        )}
                      </td>
                      <td>
                        {editable && (
                          <Link href={`${base}?id=${e.id}&documentId=${v.id}`}>
                            Edit
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!d.documents.length && (
                    <tr>
                      <td colSpan={6}>No documents added yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {editable && (
              <details
                open={!!doc}
                className="employee-document-form"
                key={doc?.id ?? "new"}
              >
                <summary>
                  {doc ? "Edit document" : "Add document details"}
                </summary>
                <Form
                  action={operate}
                  label="Save document"
                  className="grid-form"
                  resetFieldsOnSuccess
                  showResultLink={false}
                >
                  {fields("employee.document", doc?.id)}
                  <Hidden name="employeeId" value={e.id} />
                  <EmployeeDocumentFields document={doc} />
                </Form>
              </details>
            )}
          </Panel>
        </>
      )}
    </Shell>
  );
}
