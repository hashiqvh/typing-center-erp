"use client";
import { useState } from "react";
export function NotificationComposer({
  customers,
  branches,
  records,
  assets,
}: {
  assets: { id: string; name: string; customerId: string }[];
  customers: { id: string; name: string }[];
  branches: { id: string; name: string }[];
  records: {
    id: string;
    kind: string;
    label: string;
    customerId: string;
    branchId: string;
  }[];
}) {
  const [selected, setSelected] = useState("");
  const record = records.find((r) => `${r.kind}:${r.id}` === selected);
  return (
    <>
      <label className="field full">
        Related record
        <select value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Custom message</option>
          {records.map((r) => (
            <option key={`${r.kind}:${r.id}`} value={`${r.kind}:${r.id}`}>
              {r.kind} · {r.label}
            </option>
          ))}
        </select>
      </label>
      <input type="hidden" name="kind" value={record?.kind ?? "custom"} />
      <input type="hidden" name="entityId" value={record?.id ?? ""} />
      {record ? (
        <>
          <input type="hidden" name="customerId" value={record.customerId} />
          <input type="hidden" name="branchId" value={record.branchId} />
          <p className="full">
            To {customers.find((c) => c.id === record.customerId)?.name}. The
            PDF is attached for financial documents.
          </p>
        </>
      ) : (
        <>
          <label className="field">
            Customer
            <select name="customerId" aria-label="Customer" required>
              <option value="">Choose customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Branch
            <select name="branchId" aria-label="Branch" required>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {assets.length > 0 && (
        <label className="field full">
          Attach customer documents (up to five)
          <select name="assetIds" multiple size={4}>
            {assets
              .filter((a) => !record || a.customerId === record.customerId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </label>
      )}
      <label className="field full">
        Subject
        <input name="subject" required maxLength={180} />
      </label>
      <label className="field full">
        Message
        <textarea name="body" required maxLength={5000} rows={5} />
      </label>
    </>
  );
}
