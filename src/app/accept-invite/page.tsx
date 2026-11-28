import { AuthPage } from "@/components/auth-page";
import { Form } from "@/components/form";
import { Field, Hidden } from "@/components/ui";
import { acceptInvite } from "../auth-actions";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  return (
    <AuthPage
      title="Join your workspace"
      description="New accounts: choose a password of at least 12 characters. Existing users: sign in first, then return to this link; your existing password remains unchanged."
    >
      <Form action={acceptInvite} label="Accept invitation">
        <Hidden name="token" value={token} />
        <Field label="Your name" name="name" />
        <Field
          label="Password (new accounts only)"
          name="password"
          type="password"
          required={false}
        />
      </Form>
    </AuthPage>
  );
}
