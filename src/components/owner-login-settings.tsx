import { Form } from "./form";
import { Field, Hidden, Badge } from "./ui";
import { PasswordField } from "./password-field";

type Owner = {
  id: string;
  active: boolean;
  user: { name: string; email: string };
};
export function OwnerLoginSettings({
  tenantId,
  owners,
  status,
}: {
  tenantId: string;
  owners: Owner[];
  status: string;
}) {
  return (
    <section aria-label="Owner login" className="tenant-domain-settings">
      <h3>Owner login</h3>
      {owners.length ? (
        owners.map((owner) => (
          <div key={owner.id}>
            <p>
              <strong>{owner.user.name}</strong> · {owner.user.email}{" "}
              <Badge tone={owner.active ? "green" : "red"}>
                {owner.active ? "Login enabled" : "Login disabled"}
              </Badge>
            </p>
            <Form label="Update owner password" className="grid-form">
              <Hidden name="op" value="platform.owner-login" />
              <Hidden name="tenantId" value={tenantId} />
              <Hidden name="membershipId" value={owner.id} />
              <Hidden name="operation" value="password" />
              <PasswordField label="New owner password" />
            </Form>
            <p className="muted">
              Passwords cannot be retrieved. Setting a new password signs this
              account out on all devices and applies wherever this email is
              used.
            </p>
            <Form
              label={
                owner.active ? "Disable owner login" : "Enable owner login"
              }
              variant="secondary"
              confirmMessage={
                owner.active
                  ? "Disable this owner's access to this tenant and end their current sessions?"
                  : undefined
              }
            >
              <Hidden name="op" value="platform.owner-login" />
              <Hidden name="tenantId" value={tenantId} />
              <Hidden name="membershipId" value={owner.id} />
              <Hidden
                name="operation"
                value={owner.active ? "disable" : "enable"}
              />
            </Form>
          </div>
        ))
      ) : (
        <>
          <p className="muted">
            Create the owner's login directly. This replaces any pending owner
            invitation.
          </p>
          <Form label="Create owner login" className="grid-form">
            <Hidden name="op" value="platform.owner-create" />
            <Hidden name="tenantId" value={tenantId} />
            <Field label="Owner name" name="ownerName" />
            <Field label="Owner email" name="email" type="email" />
            <PasswordField />
          </Form>
        </>
      )}
      <h3>Tenant access</h3>
      <p className="muted">
        Disabling the tenant blocks access for all its owners and staff,
        including its custom domain.
      </p>
      <Form
        label={status === "suspended" ? "Enable tenant" : "Disable tenant"}
        variant="secondary"
        confirmMessage={
          status === "suspended"
            ? undefined
            : "Disable access for every user in this tenant?"
        }
      >
        <Hidden name="op" value="platform.tenant-access" />
        <Hidden name="tenantId" value={tenantId} />
        <Hidden
          name="status"
          value={status === "suspended" ? "active" : "suspended"}
        />
      </Form>
    </section>
  );
}
