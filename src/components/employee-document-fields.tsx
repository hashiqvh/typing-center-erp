"use client";
import { useState } from "react";
export const employeeDocumentLabels = {
  passport: "Passport",
  emirates_id: "Emirates ID",
  visa: "Visa",
  labour_card: "Labour card",
  insurance: "Insurance",
  other: "Other document",
};
export function EmployeeDocumentFields({
  document,
}: {
  document?: {
    kind: string;
    number: string;
    issuer: string;
    visaType: string;
    issuedOn: string | null;
    expiresOn: string | null;
    notes: string;
  };
}) {
  const [kind, setKind] = useState(document?.kind ?? "passport");
  return (
    <>
      <label className="field">
        Document type
        <select
          aria-label="Document type"
          name="kind"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          {Object.entries(employeeDocumentLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Document / policy number
        <input
          aria-label="Document / policy number"
          name="number"
          defaultValue={document?.number}
          required
          maxLength={100}
        />
      </label>
      {kind === "visa" && (
        <label className="field">
          Visa type
          <select
            aria-label="Visa type"
            name="visaType"
            defaultValue={document?.visaType || "visit"}
          >
            <option value="visit">Visit visa</option>
            <option value="employment">Employment visa</option>
            <option value="residence">Residence visa</option>
            <option value="other">Other</option>
          </select>
        </label>
      )}
      <label className="field">
        Issuing authority / insurer
        <input name="issuer" defaultValue={document?.issuer} maxLength={150} />
      </label>
      <label className="field">
        Issue date
        <input
          name="issuedOn"
          type="date"
          defaultValue={document?.issuedOn ?? ""}
        />
      </label>
      <label className="field">
        Expiry date
        <input
          name="expiresOn"
          type="date"
          defaultValue={document?.expiresOn ?? ""}
        />
      </label>
      <label className="field full">
        Notes
        <textarea
          name="notes"
          defaultValue={document?.notes}
          maxLength={1000}
        />
      </label>
    </>
  );
}
