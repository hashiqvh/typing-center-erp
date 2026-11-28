"use client";
import { useEffect, useState } from "react";
const uaeToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export function WorkingDate({
  tenantId,
  sessionKey,
  initial,
}: {
  tenantId: string;
  sessionKey: string;
  initial?: string;
}) {
  const [bulk, setBulk] = useState(false),
    [working, setWorking] = useState(uaeToday),
    [date, setDate] = useState(initial ?? uaeToday()),
    [loaded, setLoaded] = useState(false);
  const key = `bulk-entry:${tenantId}:${sessionKey}`;
  useEffect(() => {
    let saved: { enabled?: boolean; date?: string } = {};
    try {
      saved = JSON.parse(sessionStorage.getItem(key) || "{}");
    } catch {}
    const valid =
      typeof saved.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(saved.date) &&
      Number.isFinite(Date.parse(saved.date));
    const day = valid ? saved.date! : uaeToday();
    setBulk(saved.enabled === true);
    setWorking(day);
    setDate(initial ?? (saved.enabled && valid ? day : uaeToday()));
    setLoaded(true);
  }, [key, initial]);
  function remember(enabled: boolean, day: string) {
    setBulk(enabled);
    setWorking(day);
    try {
      sessionStorage.setItem(key, JSON.stringify({ enabled, date: day }));
    } catch {}
    if (!initial) setDate(enabled ? day : uaeToday());
  }
  return (
    <div className="field">
      <label className="check">
        <input
          type="checkbox"
          checked={bulk}
          disabled={!loaded}
          onChange={(e) => remember(e.target.checked, working)}
        />
        Bulk Entry Mode
      </label>
      {bulk && (
        <label>
          Working date
          <input
            aria-label="Working date"
            type="date"
            required
            value={working}
            onChange={(e) => remember(true, e.target.value)}
          />
        </label>
      )}
      <label>
        Supply date
        <input
          aria-label="Supply date"
          name="supplyAt"
          type="date"
          required
          readOnly={bulk && !initial}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      {bulk && (
        <small>
          Working date stays fixed for this tab’s entry session, including after
          midnight.{initial ? " This draft retains its saved supply date." : ""}
        </small>
      )}
    </div>
  );
}
