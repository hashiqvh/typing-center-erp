"use client";
import { useState } from "react";
export function ApplicantFields({
  value,
  identity = true,
  company = false,
}: {
  value?: {
    name: string;
    relationship: string;
    phone?: string;
    passport?: string;
    emiratesId?: string;
    details?: string;
  };
  identity?: boolean;
  company?: boolean;
}) {
  const options = [
    ...(company ? [] : ["self"]),
    "spouse",
    "child",
    "parent",
    ...(company || value?.relationship === "employee" ? ["employee"] : []),
    "other",
  ];
  const original = value?.relationship ?? "other";
  const [relationship, setRelationship] = useState(
    options.includes(original) ? original : "other",
  );
  return (
    <>
      <label className="field">
        Full name
        <input
          name="name"
          required
          maxLength={150}
          defaultValue={value?.name}
        />
      </label>
      <label className="field">
        Phone number
        <input
          name="phone"
          type="tel"
          maxLength={50}
          defaultValue={value?.phone}
        />
      </label>
      <label className="field">
        Relationship
        <select
          name="relationship"
          aria-label="Relationship"
          value={relationship}
          onChange={(e) => setRelationship(e.target.value)}
        >
          {options.map((v) => (
            <option key={v} value={v}>
              {v === "employee"
                ? "Company employee"
                : v[0].toUpperCase() + v.slice(1)}
            </option>
          ))}
        </select>
      </label>
      {relationship === "other" && (
        <label className="field">
          Specify relationship
          <input
            name="otherRelationship"
            required
            maxLength={100}
            defaultValue={
              original !== "other" && !options.includes(original)
                ? original
                : ""
            }
          />
        </label>
      )}
      {identity && (
        <>
          <label className="field">
            Emirates ID
            <input
              name="emiratesId"
              maxLength={100}
              defaultValue={value?.emiratesId}
            />
          </label>
          <label className="field">
            Passport number
            <input
              name="passport"
              maxLength={100}
              defaultValue={value?.passport}
            />
          </label>
        </>
      )}
      <label className="field full">
        Additional details
        <textarea
          name="details"
          maxLength={2000}
          defaultValue={value?.details}
        />
      </label>
    </>
  );
}
