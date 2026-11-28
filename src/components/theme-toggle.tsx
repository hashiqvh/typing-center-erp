"use client";

import { Moon, Sun } from "lucide-react";

export function ThemeToggle({
  appearance,
  cookieName = "platform-theme",
}: {
  appearance: string;
  cookieName?: string;
}) {
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label="Toggle light and dark mode"
      title="Toggle light and dark mode"
      onClick={(event) => {
        const shell = event.currentTarget.closest<HTMLElement>(".shell");
        if (!shell) return;
        const current = shell.dataset.theme ?? appearance;
        const dark =
          current === "dark" ||
          (current === "system" &&
            window.matchMedia("(prefers-color-scheme: dark)").matches);
        const next = dark ? "light" : "dark";
        shell.dataset.theme = next;
        document.cookie = `${cookieName}=${next}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
      }}
    >
      <Sun className="theme-sun" size={19} aria-hidden="true" />
      <Moon className="theme-moon" size={19} aria-hidden="true" />
    </button>
  );
}
