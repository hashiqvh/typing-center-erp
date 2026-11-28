"use client";
import { useEffect, useState } from "react";
export function WorkingDate({
  tenantId,
  sessionKey,
  initial,
}: {
  tenantId: string;
  sessionKey: string;
  initial?: string;
}) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [working, setWorking] = useState(today),
    [date, setDate] = useState(initial ?? today);
  const key = `working-date:${tenantId}:${sessionKey}`;
  useEffect(() => {
    const saved = sessionStorage.getItem(key) || today;
    sessionStorage.setItem(key, saved);
    setWorking(saved);
    if (!initial) setDate(saved);
  }, [key, initial, today]);
  return (
    <div className="field">
      <label>
        Supply date
        <input
          aria-label="Supply date"
          name="supplyAt"
          type="date"
          value={date}
          required
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <small>
        Working date: {working} (UAE). This document’s date can be changed
        separately.
      </small>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          sessionStorage.setItem(key, date);
          setWorking(date);
        }}
      >
        Use this date for next documents
      </button>
    </div>
  );
}
