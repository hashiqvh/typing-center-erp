"use client";
import { useEffect, useState } from "react";
import { CustomerSelect } from "./customer-select";
import { Allocations } from "./line-editor";
export function PaymentEntry({
  tenantId,
  accounts = [],
  customers,
  branches,
  initialCustomer = "",
  initialBranch = "",
  fixed = false,
}: {
  tenantId: string;
  accounts?: { id: string; name: string; kind: string; branchId: string }[];
  customers: { id: string; name: string }[];
  branches: { id: string; name: string }[];
  initialCustomer?: string;
  initialBranch?: string;
  fixed?: boolean;
}) {
  const [customer, setCustomer] = useState(initialCustomer),
    [branch, setBranch] = useState(initialBranch || branches[0]?.id || ""),
    [rows, setRows] = useState<
      {
        id: string;
        number: string;
        customerId: string;
        branchId: string;
        due: string;
      }[]
    >([]),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    setRows([]);
    setError("");
    if (!customer || !branch) return;
    const controller = new AbortController();
    setLoading(true);
    fetch(
      `/t/${tenantId}/lookups?type=invoices&customerId=${encodeURIComponent(customer)}&branchId=${encodeURIComponent(branch)}`,
      { signal: controller.signal },
    )
      .then(async (r) => {
        if (!r.ok) throw new Error();
        setRows(await r.json());
      })
      .catch((e) => {
        if (e.name !== "AbortError")
          setError(
            "Unable to load outstanding invoices. Retry by reselecting the customer.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [tenantId, customer, branch]);
  return (
    <div className="full payment-entry">
      {!fixed && (
        <div className="two-col">
          <CustomerSelect
            tenantId={tenantId}
            initial={customers}
            value={customer}
            onChange={setCustomer}
          />
          <label className="field">
            Branch
            <select
              aria-label="Branch"
              name="branchId"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {!fixed && (
        <label className="field">
          Deposit account
          <select key={branch} name="accountId">
            <option value="">Default account for payment method</option>
            {accounts
              .filter((a) => a.branchId === branch)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.kind})
                </option>
              ))}
          </select>
        </label>
      )}
      {loading && <p role="status">Loading outstanding invoices…</p>}
      {error && <p role="alert">{error}</p>}
      <Allocations key={`${customer}:${branch}`} invoices={rows} />
    </div>
  );
}
