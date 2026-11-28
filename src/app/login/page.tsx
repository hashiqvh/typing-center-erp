import Link from "next/link";
import { AuthPage } from "@/components/auth-page";
import { Form } from "@/components/form";
import { Field, Hidden } from "@/components/ui";
import { login } from "../auth-actions";
import { requestDomain } from "@/lib/request-domain";
export default async function Login() {
  const domain = await requestDomain();
  return (
    <AuthPage
      title={domain ? domain.name : "Welcome back"}
      description={
        domain ? `Sign in to ${domain.name}.` : "Sign in to your typing center."
      }
      tenantDomain={!!domain}
    >
      <Form action={login} label="Sign in">
        <Hidden name="portal" value="tenant" />
        <Field label="Email address" name="email" type="email" />
        <Field label="Password" name="password" type="password" />
        <Link href="/forgot-password">Forgot your password?</Link>
      </Form>
    </AuthPage>
  );
}
