import { redirect } from "next/navigation";
import { session } from "@/lib/auth";
import { AuthPage } from "@/components/auth-page";
import { Form } from "@/components/form";
import { Field } from "@/components/ui";
import { MfaSetup } from "@/components/mfa-setup";
import { verifyMfa, skipMfa } from "../auth-actions";
export default async function Mfa({
  searchParams,
}: {
  searchParams: Promise<{ enroll?: string }>;
}) {
  const { enroll } = await searchParams;
  const s = await session();
  if (!s?.user.platform) redirect("/platform/login");
  if (s.mfa || (s.mfaSkipped && !s.user.totpEnabled && enroll !== "1"))
    redirect("/platform");
  return (
    <AuthPage
      title="Two-step verification"
      description={
        s.user.totpEnabled
          ? "Enter the current code from your authenticator."
          : "Set up your authenticator now, or skip for now and enable it later from the platform dashboard."
      }
    >
      {!s.user.totpEnabled && <MfaSetup />}
      <Form action={verifyMfa} label="Verify and continue">
        <Field label="Authenticator code" name="code" />
      </Form>
      {!s.user.totpEnabled && (
        <Form action={skipMfa} label="Skip for now" variant="secondary" />
      )}
    </AuthPage>
  );
}
