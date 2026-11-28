import { AuthPage } from "@/components/auth-page";
import { Form } from "@/components/form";
import { Field } from "@/components/ui";
import { requestReset } from "../auth-actions";
export default function Page() {
  return (
    <AuthPage
      title="Reset your password"
      description="Enter your account email to request a reset link."
    >
      <Form action={requestReset} label="Send reset link">
        <Field label="Email address" name="email" type="email" />
      </Form>
    </AuthPage>
  );
}
