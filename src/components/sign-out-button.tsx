"use client";

import { LogOut } from "lucide-react";
import { logout } from "@/app/auth-actions";

export function SignOutButton() {
  return (
    <form
      action={logout}
      onSubmit={(event) => {
        if (!window.confirm("Are you sure you want to sign out?"))
          event.preventDefault();
      }}
    >
      <button type="submit" className="secondary">
        <LogOut size={16} aria-hidden="true" /> Sign out
      </button>
    </form>
  );
}
