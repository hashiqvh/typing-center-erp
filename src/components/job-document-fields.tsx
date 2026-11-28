"use client";
import { useState } from "react";
import type { JobItem } from "@/lib/job-workflow";
export function JobDocumentFields({ items }: { items: JobItem[] }) {
  const [key, setKey] = useState(items.length === 1 ? items[0].key : "");
  const item = items.find((i) => i.key === key);
  return (
    <>
      <label className="field">
        Service item
        <select
          aria-label="Service item"
          name="serviceKey"
          required={items.length > 0}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        >
          <option value="">Choose service</option>
          {items.map((i) => (
            <option key={i.key} value={i.key}>
              {i.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Document requirement
        <select key={key} aria-label="Document requirement" name="requirement">
          <option value="">Additional document</option>
          {item?.documents.map((d, i) => (
            <option key={i} value={d}>
              {d}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
