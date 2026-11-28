"use client";
import { useState } from "react";
export function LocationFields({
  locations,
}: {
  locations: { id: string; name: string }[];
}) {
  const [id, setId] = useState(""),
    [name, setName] = useState("");
  return (
    <>
      <label className="field">
        Location to edit
        <select
          aria-label="Location to edit"
          value={id}
          onChange={(e) => {
            const location = locations.find((l) => l.id === e.target.value);
            setId(location?.id ?? "");
            setName(location?.name ?? "");
          }}
        >
          <option value="">Create a new location</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <input type="hidden" name="id" value={id} />
      <label className="field">
        Location name
        <input
          name="name"
          required
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
    </>
  );
}
