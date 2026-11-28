import { AuthPage } from "@/components/auth-page";
import { Form } from "@/components/form";
import { Field, Hidden } from "@/components/ui";
import { login } from "@/app/auth-actions";
export default function Login() {
  return (
    <AuthPage
      title="Platform sign-in"
      description="Manage tenants, subscriptions, and platform settings. Two-step verification is available for your account."
    >
      <Form action={login} label="Continue securely">
        <Hidden name="portal" value="platform" />
        <Field label="Administrator email" name="email" type="email" />
        <Field label="Password" name="password" type="password" />
      </Form>
    </AuthPage>
  );
}
