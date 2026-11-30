"use client";
import { useEffect, useState } from "react";

const uaeToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

/**
 * WorkingDate — supply date field for invoice/quotation draft forms.
 *
 * Bulk Entry Mode is now enabled from the Overview dashboard, not here.
 * When bulk mode is active (sessionStorage), the supply date is pre-filled
 * with the working date. Staff may still override the date per-draft.
 *
 * The `initial` prop is set when editing an existing draft (keeps its saved date).
 */
export function WorkingDate({
  tenantId,
  sessionKey,
  initial,
}: {
  tenantId: string;
  sessionKey: string;
  initial?: string;
}) {
  const key = `bulk-entry:${tenantId}:${sessionKey}`;
  const [date, setDate] = useState(initial ?? uaeToday());
  const [bulkActive, setBulkActive] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || "{}") as {
        enabled?: boolean;
        date?: string;
      };
      const valid =
        typeof saved.date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(saved.date) &&
        Number.isFinite(Date.parse(saved.date));
      if (saved.enabled === true && valid) {
        setBulkActive(true);
        if (!initial) setDate(saved.date!);
      }
    } catch {}
    setLoaded(true);
  }, [key, initial]);

  return (
    <div className="field">
      <label>
        Supply date
        <input
          aria-label="Supply date"
          name="supplyAt"
          type="date"
          required
          value={loaded ? date : (initial ?? uaeToday())}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      {bulkActive && !initial && (
        <small>
          Bulk Entry Mode is active. Working date applied as supply date.
        </small>
      )}
    </div>
  );
}
