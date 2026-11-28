import { randomUUID } from "node:crypto";
import { operate } from "@/app/operations-actions";
import { PasswordField } from "./password-field";
import { Form } from "./form";
import { Panel, Field, Hidden, Badge } from "./ui";

type Staff = {
  userId: string;
  roleId: string;
  branchIds: string[];
  active: boolean;
  user: { name: string; email: string };
  role: { name: string };
};
export function EmployeeLoginPanel({
  tenantId,
  employee,
  members,
  roles,
  branches,
  editable,
}: {
  tenantId: string;
  employee: {
    id: string;
    userId: string | null;
    branchId: string;
    email: string;
    active: boolean;
  };
  members: Staff[];
  roles: { id: string; name: string }[];
  branches: { id: string; name: string }[];
  editable: boolean;
}) {
  const member = members.find((m) => m.userId === employee.userId);
  if (employee.userId && !member)
    return (
      <Panel title="Login & permissions">
        <p>The business owner manages this login’s access.</p>
      </Panel>
    );
  const hidden = () => (
    <>
      <Hidden name="tenantId" value={tenantId} />
      <Hidden name="id" value={employee.id} />
      <Hidden name="op" value="employee.login" />
      <Hidden name="requestKey" value={randomUUID()} />
    </>
  );
  const access = () => (
    <>
      <label className="field">
        Login role
        <select
          name="roleId"
          required
          defaultValue={
            member?.roleId ?? roles.find((r) => r.name === "Typing staff")?.id
          }
        >
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Login status
        <select
          name="active"
          defaultValue={String(member?.active ?? employee.active)}
        >
          <option value="true" disabled={!employee.active}>
            Enabled
          </option>
          <option value="false">Disabled</option>
        </select>
      </label>
      <fieldset className="full">
        <legend>Branch access</legend>
        {branches.map((b) => (
          <label className="check" key={b.id}>
            <input
              type="checkbox"
              name="branchIds"
              value={b.id}
              defaultChecked={(
                member?.branchIds ?? [employee.branchId]
              ).includes(b.id)}
            />
            {b.name}
          </label>
        ))}
      </fieldset>
    </>
  );
  return (
    <Panel
      title="Login & permissions"
      description="Set the staff role and branches they can work in. Role permissions control the pages and actions available after login."
    >
      {member ? (
        <>
          <p>
            {member.user.email} ·{" "}
            <Badge>{member.active ? "Enabled" : "Disabled"}</Badge>
          </p>
          <Form
            action={operate}
            label="Save login access"
            className="grid-form"
            disabled={!editable}
            showResultLink={false}
          >
            {hidden()}
            {access()}
          </Form>
          <p className="muted">
            Staff can change their password from their profile. Saving access
            signs out existing sessions.
          </p>
        </>
      ) : (
        <>
          <Form
            action={operate}
            label="Create staff login"
            className="grid-form"
            disabled={!editable}
            showResultLink={false}
          >
            {hidden()}
            <Field
              name="loginEmail"
              label="Login email"
              type="email"
              value={employee.email}
            />
            <PasswordField label="Staff password" />
            {access()}
          </Form>
          {!!members.length && (
            <details>
              <summary>Link an existing staff login</summary>
              <Form
                action={operate}
                label="Link staff login"
                className="grid-form"
                disabled={!editable}
                showResultLink={false}
              >
                {hidden()}
                <label className="field">
                  Existing staff login
                  <select name="existingUserId" required>
                    <option value="">Choose a login</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.user.name} · {m.user.email}
                      </option>
                    ))}
                  </select>
                </label>
                {access()}
              </Form>
            </details>
          )}
        </>
      )}
    </Panel>
  );
}
