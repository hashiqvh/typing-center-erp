"use client";
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  startTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { mutate } from "@/app/actions";
import type { Result } from "@/app/auth-actions";
export function Form({
  children,
  action = mutate,
  label = "Save changes",
  className = "",
  disabled = false,
  variant = "primary",
  resetFieldsOnSuccess = false,
  showResultLink = true,
  confirmMessage,
  buttonIcon,
}: {
  children?: ReactNode;
  action?: (state: Result, form: FormData) => Promise<Result>;
  label?: string;
  className?: string;
  disabled?: boolean;
  variant?: "primary" | "secondary";
  resetFieldsOnSuccess?: boolean;
  showResultLink?: boolean;
  confirmMessage?: string;
  buttonIcon?: ReactNode;
}) {
  const router = useRouter();
  const hasRecord = useRef(false);
  const [state, submit, pending] = useActionState(action, {});
  const formRef = useRef<HTMLFormElement>(null);
  const [resetVersion, setResetVersion] = useState(0);
  useEffect(() => {
    if (state.success) {
      formRef.current?.reset();
      if (resetFieldsOnSuccess || !hasRecord.current)
        setResetVersion((version) => version + 1);
      if (state.link?.startsWith("/t/") && state.link.includes("?id="))
        router.push(state.link);
      router.refresh();
    }
  }, [state, resetFieldsOnSuccess, router]);
  return (
    <form
      ref={formRef}
      action={submit}
      className={`form ${className}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (confirmMessage && !window.confirm(confirmMessage)) return;
        const data = new FormData(event.currentTarget);
        hasRecord.current = !!data.get("id");
        startTransition(() => submit(data));
      }}
    >
      <fieldset key={resetVersion} disabled={pending || disabled}>
        {children}
        <button
          className={variant}
          type="submit"
          aria-label={buttonIcon ? (pending ? "Saving…" : label) : undefined}
          title={buttonIcon ? label : undefined}
          aria-busy={pending || undefined}
        >
          {buttonIcon ?? (pending ? "Saving…" : label)}
        </button>
      </fieldset>
      <div aria-live="polite">
        {state.error && (
          <p role="alert" className="notice error">
            {state.error}
          </p>
        )}
        {state.success && <p className="notice success">{state.success}</p>}
        {showResultLink && state.link && !state.link.startsWith("/t/") && (
          <p className="invite-link">
            <a href={state.link}>{state.link}</a>
          </p>
        )}
      </div>
    </form>
  );
}
