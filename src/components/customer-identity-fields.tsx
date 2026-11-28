"use client";

import { useState } from "react";

export function CustomerIdentityFields({
  initialKind = "individual",
  name = "",
}: {
  initialKind?: string;
  name?: string;
}) {
  const [kind, setKind] = useState(initialKind);
  return (
    <>
      <label className="field">
        Customer type
        <select
          aria-label="Customer type"
          name="kind"
          value={kind}
          onChange={(event) => setKind(event.target.value)}
        >
          <option value="individual">Individual</option>
          <option value="company">Company</option>
        </select>
      </label>
      <label className="field">
        {kind === "company" ? "Company name" : "Name as per passport"}
        <input name="name" defaultValue={name} required maxLength={150} />
      </label>
    </>
  );
}
