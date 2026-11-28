"use client";
import { useEffect, useState } from "react";
import { CustomerSelect } from "./customer-select";
export function DocumentCustomer({
  tenantId,
  customers,
  customerId,
  applicantId,
}: {
  tenantId: string;
  customers: { id: string; name: string }[];
  customerId?: string;
  applicantId?: string | null;
}) {
  const [customer, setCustomer] = useState(customerId ?? ""),
    [applicant, setApplicant] = useState(applicantId ?? "new"),
    [rows, setRows] = useState<{ id: string; name: string }[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    if (!customer) return;
    const controller = new AbortController();
    fetch(
      `/t/${tenantId}/lookups?type=applicants&customerId=${encodeURIComponent(customer)}`,
      { signal: controller.signal },
    )
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(setRows)
      .catch((e) => {
        if (e.name !== "AbortError")
          setError(
            "Could not load applicants. Try selecting the customer again.",
          );
      });
    return () => controller.abort();
  }, [customer, tenantId]);
  return (
    <div className="full two-col">
      <CustomerSelect
        tenantId={tenantId}
        initial={customers}
        value={customerId}
        onChange={(id) => {
          setCustomer(id);
          setApplicant("new");
          setRows([]);
          setError("");
        }}
      />
      <label className="field">
        Applicant
        <select
          aria-label="Applicant"
          name="applicantRecordId"
          value={applicant}
          onChange={(e) => setApplicant(e.target.value)}
          disabled={!customer}
        >
          <option value="new">Add applicant</option>
          {applicant !== "new" && !rows.some((a) => a.id === applicant) && (
            <option value={applicant}>Selected applicant</option>
          )}
          {rows.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      {customer && applicant === "new" && (
        <>
          <label className="field">
            Applicant name as per passport
            <input
              name="applicantName"
              required
              maxLength={150}
              key={customer}
              defaultValue={
                customers.find((c) => c.id === customer)?.name ?? ""
              }
            />
          </label>
          <label className="field">
            Relationship
            <select name="applicantRelationship">
              <option value="self">Customer themselves</option>
              <option value="spouse">Spouse</option>
              <option value="child">Child</option>
              <option value="employee">Company employee</option>
              <option value="other">Other</option>
            </select>
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
