"use client";

import { useId, useState } from "react";

export function PasswordField({
  label = "Owner password",
  name = "password",
}: {
  label?: string;
  name?: string;
}) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="password-entry">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          required
          minLength={12}
          maxLength={128}
          autoComplete="new-password"
          aria-describedby={`${id}-help`}
        />
        <button
          type="button"
          className="secondary"
          aria-label={
            visible
              ? `Hide ${label.toLowerCase()}`
              : `Show ${label.toLowerCase()}`
          }
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
      <small id={`${id}-help`} className="muted">
        At least 12 characters.
      </small>
    </div>
  );
}
