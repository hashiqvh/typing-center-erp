"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CustomerSelect } from "./customer-select";
import { ApplicantFields } from "./applicant-fields";
import { createDocumentApplicant } from "@/app/applicant-actions";
export function DocumentCustomer({
  tenantId,
  customers,
  customerId,
  applicantId,
  canManage = true,
  canViewIdentity = true,
}: {
  tenantId: string;
  customers: { id: string; name: string; kind?: string }[];
  customerId?: string;
  applicantId?: string | null;
  canManage?: boolean;
  canViewIdentity?: boolean;
}) {
  const [customer, setCustomer] = useState(customerId ?? ""),
    [kind, setKind] = useState(
      customers.find((c) => c.id === customerId)?.kind ?? "individual",
    ),
    [applicant, setApplicant] = useState(applicantId ?? ""),
    [rows, setRows] = useState<{ id: string; name: string }[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [retry, setRetry] = useState(0),
    [adding, setAdding] = useState(false),
    [saving, setSaving] = useState(false),
    [saveError, setSaveError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const requestKey = useRef("");
  useEffect(() => {
    if (adding) dialog.current?.showModal();
  }, [adding]);
  useEffect(() => {
    setRows([]);
    setError("");
    if (!customer) return;
    const controller = new AbortController();
    setLoading(true);
    fetch(
      `/t/${tenantId}/lookups?type=applicants&customerId=${encodeURIComponent(customer)}`,
      { signal: controller.signal },
    )
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(setRows)
      .catch(() => {
        if (!controller.signal.aborted) setError("Could not load applicants.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [customer, tenantId, retry]);
  return (
    <div className="full two-col">
      <CustomerSelect
        tenantId={tenantId}
        initial={customers}
        value={customerId}
        onChange={(id, row) => {
          if (id === customer) return;
          setCustomer(id);
          setKind(String(row?.kind ?? "individual"));
          setApplicant("");
          setRows([]);
          setError("");
          setAdding(false);
        }}
      />
      <div className="field">
        <input type="hidden" name="applicantRecordId" value={applicant} />
        <label>
          Applicant
          <select
            aria-label="Applicant"
            value={applicant}
            required
            disabled={!customer || loading}
            onChange={(e) => {
              if (e.target.value === "add") {
                setSaveError("");
                requestKey.current = crypto.randomUUID();
                setAdding(true);
              } else setApplicant(e.target.value);
            }}
          >
            <option value="">
              {loading ? "Loading applicants…" : "Select applicant"}
            </option>
            {applicant &&
              applicant !== "self" &&
              !rows.some((a) => a.id === applicant) && (
                <option value={applicant}>Selected applicant</option>
              )}
            {kind === "individual" && (
              <option value="self">Self — customer themselves</option>
            )}
            {rows.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            {canManage && <option value="add">+ Add applicant</option>}
          </select>
        </label>
        {customer && !loading && !rows.length && !error && (
          <small>
            No linked applicants yet.{" "}
            {kind === "individual"
              ? "Choose Self or add an applicant."
              : "Add an applicant to continue."}
          </small>
        )}
        {error && (
          <small role="alert">
            {error}{" "}
            <button type="button" onClick={() => setRetry((v) => v + 1)}>
              Retry
            </button>
          </small>
        )}
      </div>
      {adding &&
        createPortal(
          <dialog
            ref={dialog}
            className="applicant-dialog"
            aria-labelledby="applicant-dialog-title"
            onCancel={(e) => {
              if (saving) e.preventDefault();
              else setAdding(false);
            }}
          >
            <form
              className="form grid-form"
              onSubmit={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                setSaving(true);
                setSaveError("");
                const f = new FormData(e.currentTarget);
                f.set("customerId", customer);
                f.set("requestKey", requestKey.current);
                try {
                  const result = await createDocumentApplicant(tenantId, f);
                  if (result.error) setSaveError(result.error);
                  else if (result.id) {
                    setRows((old) => [
                      ...old,
                      { id: result.id!, name: result.name! },
                    ]);
                    setApplicant(result.id);
                    setAdding(false);
                  }
                } catch {
                  setSaveError("Could not save applicant. Try again.");
                } finally {
                  setSaving(false);
                }
              }}
            >
              <h2 id="applicant-dialog-title" className="full">
                Add applicant
              </h2>
              <fieldset disabled={saving}>
                <ApplicantFields
                  identity={canViewIdentity}
                  company={kind === "company"}
                />
                <div className="full action-row">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setAdding(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="primary">
                    {saving ? "Saving…" : "Save applicant"}
                  </button>
                </div>
              </fieldset>
              {saveError && (
                <p role="alert" className="notice error full">
                  {saveError}
                </p>
              )}
            </form>
          </dialog>,
          document.body,
        )}
    </div>
  );
}
