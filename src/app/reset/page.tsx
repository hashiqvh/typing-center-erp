import { AuthPage } from "@/components/auth-page";
import { Form } from "@/components/form";
import { Field, Hidden } from "@/components/ui";
import { resetPassword } from "../auth-actions";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  return (
    <AuthPage
      title="Choose a new password"
      description="Use at least 12 characters. All existing sessions will be signed out."
    >
      <Form action={resetPassword} label="Change password">
        <Hidden name="token" value={token} />
        <Field label="New password" name="password" type="password" />
      </Form>
    </AuthPage>
  );
}
