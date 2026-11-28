"use client";
import { useState } from "react";
export function InvoicePaymentFields({
  accounts,
  canCollect,
}: {
  accounts: { id: string; name: string; kind: string }[];
  canCollect: boolean;
}) {
  const [received, setReceived] = useState(false);
  const [entries, setEntries] = useState([
    { method: "cash", amount: "", accountId: "", reference: "" },
  ]);
  const update = (i: number, key: string, value: string) =>
    setEntries((rows) =>
      rows.map((r, j) =>
        i === j
          ? {
              ...r,
              [key]: value,
              ...(key === "method" ? { accountId: "" } : {}),
            }
          : r,
      ),
    );
  return (
    <div className="invoice-payment-fields">
      <label className="field">
        Payment status
        <select
          aria-label="Payment status"
          name="receivePayment"
          value={String(received)}
          onChange={(e) => setReceived(e.target.value === "true")}
        >
          <option value="false">Unpaid / collect later</option>
          <option value="true" disabled={!canCollect}>
            Record payment with invoice
          </option>
        </select>
      </label>
      {received && (
        <>
          <input
            type="hidden"
            name="paymentEntries"
            value={JSON.stringify(entries)}
          />
          {entries.map((r, i) => (
            <div className="two-col" key={i}>
              <label className="field">
                Payment method
                <select
                  aria-label={
                    i === 0 ? "Payment method" : `Payment ${i + 1} method`
                  }
                  value={r.method}
                  onChange={(e) => update(i, "method", e.target.value)}
                >
                  <option value="cash">Cash</option>
                  <option value="bank">Bank transfer</option>
                  <option value="card">Card</option>
                </select>
              </label>
              <label className="field">
                Receiving account
                <select
                  aria-label={
                    i === 0 ? "Receiving account" : `Payment ${i + 1} account`
                  }
                  value={r.accountId}
                  onChange={(e) => update(i, "accountId", e.target.value)}
                >
                  <option value="">Default {r.method} account</option>
                  {accounts
                    .filter((a) => a.kind === r.method)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="field">
                Amount (AED)
                {entries.length === 1 && (
                  <small>Leave blank for the full invoice amount.</small>
                )}
                <input
                  aria-label={`Payment ${i + 1} amount`}
                  value={r.amount}
                  inputMode="decimal"
                  required={entries.length > 1}
                  onChange={(e) => update(i, "amount", e.target.value)}
                />
              </label>
              <label className="field">
                Payment reference (optional)
                <input
                  value={r.reference}
                  maxLength={150}
                  onChange={(e) => update(i, "reference", e.target.value)}
                />
              </label>
              {entries.length > 1 && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setEntries(entries.filter((_, j) => j !== i))}
                >
                  Remove payment {i + 1}
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="secondary"
            disabled={entries.length >= 10}
            onClick={() =>
              setEntries([
                ...entries,
                { method: "cash", amount: "", accountId: "", reference: "" },
              ])
            }
          >
            Add split payment
          </button>
        </>
      )}
      <p className="muted">
        {received
          ? "Each payment creates a separate receipt. Any remaining invoice balance stays outstanding."
          : "Issuing alone creates no receipt or money movement."}
      </p>
    </div>
  );
}
