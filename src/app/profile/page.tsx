import { SignOutButton } from "@/components/sign-out-button";
import { workspaceLinks, platformLinks } from "@/lib/navigation";
import { scoped } from "@/lib/db";
import Link from "next/link";
import { requireUser, tenantAccess } from "@/lib/auth";
import { Shell, Heading, Panel, Field } from "@/components/ui";
import { Form } from "@/components/form";
import { saveProfile, changePassword } from "./actions";
export default async function Profile({
  searchParams,
}: {
  searchParams: Promise<{ tenantId?: string }>;
}) {
  const u = await requireUser();
  let tenantId = (await searchParams).tenantId;
  if (!tenantId && !u.platform) {
    const memberships = await scoped(u.id, "", false, (tx) =>
      tx.membership.findMany({
        where: { userId: u.id, active: true },
        select: { tenantId: true },
        take: 2,
      }),
    );
    if (memberships.length === 1) tenantId = memberships[0].tenantId;
  }
  const context =
    tenantId && !u.platform
      ? await tenantAccess(
          tenantId,
          "dashboard.view",
          false,
          async (_tx, ctx) => ({
            name: ctx.tenant.name,
            color: ctx.tenant.color,
            links: workspaceLinks(tenantId!, ctx.role),
          }),
        )
      : null;
  const back = u.platform
    ? "/platform"
    : tenantId
      ? `/t/${tenantId}/overview`
      : "/workspaces";
  return (
    <Shell
      name={context?.name ?? "Account"}
      color={context?.color}
      platformMfa={u.totpEnabled}
      user={u.name}
      appearance={u.appearance}
      section="profile"
      platform={u.platform}
      links={
        u.platform
          ? platformLinks
          : (context?.links ?? [
              { key: "profile", label: "My profile", href: "/profile" },
              { key: "overview", label: "Businesses", href: back },
            ])
      }
    >
      <Heading eyebrow="ACCOUNT" title="My profile">
        <Link className="secondary" href={back}>
          Back to {u.platform ? "platform" : "dashboard"}
        </Link>
      </Heading>
      <Panel title="Personal details">
        <Form
          action={saveProfile}
          className="grid-form"
          label="Save profile"
          showResultLink={false}
        >
          <Field label="Full name" name="name" value={u.name} required />
          <label className="field">
            Email
            <input type="email" value={u.email} readOnly />
          </label>
          <label className="field">
            Appearance
            <select name="appearance" defaultValue={u.appearance}>
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
        </Form>
      </Panel>
      <Panel
        title="Change password"
        description="Use at least 12 characters. Changing your password signs out your other sessions."
      >
        <Form
          action={changePassword}
          className="grid-form"
          label="Change password"
          resetFieldsOnSuccess
          showResultLink={false}
        >
          <Field
            label="Current password"
            name="currentPassword"
            type="password"
            required
          />
          <Field
            label="New password"
            name="newPassword"
            type="password"
            required
          />
          <Field
            label="Confirm new password"
            name="confirmPassword"
            type="password"
            required
          />
        </Form>
      </Panel>
      {u.platform && (
        <Panel title="Two-step verification">
          <p>
            {u.totpEnabled
              ? "Authenticator verification is enabled."
              : "Authenticator verification is not enabled."}
          </p>
          {!u.totpEnabled && (
            <Link className="secondary" href="/mfa">
              Set up authenticator
            </Link>
          )}
        </Panel>
      )}
      <SignOutButton />
    </Shell>
  );
}
