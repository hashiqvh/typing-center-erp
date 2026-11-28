"use client";
import { useState } from "react";
export function CompanyVat({
  enabled,
  taxNumber,
}: {
  enabled: boolean;
  taxNumber: string;
}) {
  const [on, setOn] = useState(enabled);
  return (
    <div className="field">
      <label className="check">
        <input
          type="checkbox"
          name="vatEnabled"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
        />
        VAT registered
      </label>
      {on && (
        <label>
          Tax registration number
          <input
            name="taxNumber"
            aria-label="Tax registration number"
            required
            pattern="[0-9]{15}"
            maxLength={15}
            defaultValue={taxNumber}
            aria-describedby="vat-registration-help"
          />
          <small id="vat-registration-help">
            Enter the company’s 15-digit UAE TRN.
          </small>
        </label>
      )}
      <small>
        {on
          ? "VAT uses the tax treatments configured on your services."
          : "New invoices and quotations will not calculate or display VAT."}
      </small>
    </div>
  );
}
