"use client";
import { useState, useTransition } from "react";
import { useRouter, usePathname } from "next/navigation";
import { switchBranch } from "@/app/branch-actions";
export function BranchSwitcher({
  tenantId,
  branches,
  value,
}: {
  tenantId: string;
  branches: { id: string; name: string }[];
  value: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const router = useRouter(),
    path = usePathname();
  return (
    <div className="branch-switcher">
      <label className="field">
        Switch branch
        <select
          aria-label="Switch branch"
          value={value}
          disabled={pending}
          onChange={(e) => {
            const id = e.target.value;
            start(async () => {
              try {
                await switchBranch(tenantId, id);
                setError("");
                router.push(path);
                router.refresh();
              } catch {
                setError("Unable to switch branch. Please try again.");
              }
            });
          }}
        >
          <option value="">All accessible branches</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
