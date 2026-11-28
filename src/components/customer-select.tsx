"use client";
import { useState } from "react";
export function CustomerSelect({
  tenantId,
  initial,
  value,
  onChange,
}: {
  tenantId: string;
  initial: { id: string; name: string }[];
  value?: string;
  onChange?: (v: string) => void;
}) {
  const [options, setOptions] = useState(initial),
    [selected, setSelected] = useState(value ?? ""),
    [query, setQuery] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <div className="field">
      <label>
        Customer
        <select
          aria-label="Customer"
          name="customerId"
          value={selected}
          required
          onChange={(e) => {
            setSelected(e.target.value);
            onChange?.(e.target.value);
          }}
        >
          <option value="">Choose customer</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <div className="lookup-search">
        <input
          type="search"
          aria-label="Find customer by name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find another customer…"
        />
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              const res = await fetch(
                `/t/${tenantId}/lookups?type=customers&q=${encodeURIComponent(query)}`,
              );
              if (!res.ok) throw new Error();
              const found = (await res.json()) as {
                id: string;
                name: string;
              }[];
              const current = options.find((o) => o.id === selected);
              setOptions([
                ...(current ? [current] : []),
                ...found.filter((c) => c.id !== selected),
              ]);
              if (!found.length) setError("No matching customers.");
            } catch {
              setError("Could not load customers.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Loading…" : "Find"}
        </button>
      </div>
      {error && <small role="status">{error}</small>}
    </div>
  );
}
