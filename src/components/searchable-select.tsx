"use client";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
export type LookupOption = { id: string; name: string; [key: string]: unknown };
export function SearchableSelect({
  label,
  name,
  value,
  selectedLabel,
  endpoint,
  onSelect,
  disabled = false,
}: {
  label: string;
  name?: string;
  value: string;
  selectedLabel?: string;
  endpoint: string;
  onSelect: (option: LookupOption) => void;
  disabled?: boolean;
}) {
  const id = useId(),
    root = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    [rows, setRows] = useState<LookupOption[]>([]),
    [more, setMore] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [active, setActive] = useState(-1),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setBusy(true);
    setError("");
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `${endpoint}&paginated=1&q=${encodeURIComponent(query)}&page=${page}`,
          { signal: controller.signal },
        );
        if (!res.ok) throw Error();
        const data = await res.json();
        setRows((old) => (page ? [...old, ...data.items] : data.items));
        setMore(data.hasMore);
        setActive(-1);
      } catch (e) {
        if (!controller.signal.aborted)
          setError("Could not load results. Try again.");
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, page, endpoint, retry]);
  function choose(row: LookupOption) {
    onSelect(row);
    setOpen(false);
    root.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }
  return (
    <div className="field searchable-select" ref={root}>
      <label id={`${id}-label`}>{label}</label>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        type="button"
        className="searchable-trigger"
        aria-labelledby={`${id}-label ${id}-value`}
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => {
          setOpen(!open);
          setQuery("");
          setPage(0);
          setRows([]);
        }}
      >
        <span id={`${id}-value`}>
          {selectedLabel || `Select ${label.toLowerCase()}`}
        </span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open && (
        <div className="searchable-popover">
          <div className="searchable-input">
            <Search size={15} aria-hidden="true" />
            <input
              ref={input}
              role="combobox"
              aria-label={`Search ${label.toLowerCase()}`}
              aria-expanded="true"
              aria-controls={`${id}-list`}
              aria-autocomplete="list"
              aria-activedescendant={
                active >= 0 ? `${id}-option-${active}` : undefined
              }
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
                setRows([]);
                setActive(-1);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setOpen(false);
                  root.current
                    ?.querySelector<HTMLButtonElement>("button")
                    ?.focus();
                }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) =>
                    Math.max(
                      0,
                      Math.min(
                        rows.length - 1,
                        a + (e.key === "ArrowDown" ? 1 : -1),
                      ),
                    ),
                  );
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (active >= 0 && rows[active]) choose(rows[active]);
                }
              }}
            />
          </div>
          <div role="listbox" id={`${id}-list`} aria-labelledby={`${id}-label`}>
            {rows.map((row, i) => (
              <button
                type="button"
                role="option"
                id={`${id}-option-${i}`}
                aria-selected={row.id === value}
                data-active={i === active}
                key={row.id}
                onClick={() => choose(row)}
              >
                {String(row.label ?? row.name)}
              </button>
            ))}
          </div>
          {busy && <small role="status">Loading…</small>}
          {!busy && !error && !rows.length && (
            <small role="status">No matching results.</small>
          )}
          {error && (
            <div role="alert">
              {error}
              <button type="button" onClick={() => setRetry((n) => n + 1)}>
                Retry
              </button>
            </div>
          )}
          {more && !busy && (
            <button
              type="button"
              className="secondary"
              onClick={() => setPage((p) => p + 1)}
            >
              Load more
            </button>
          )}
        </div>
      )}
    </div>
  );
}
