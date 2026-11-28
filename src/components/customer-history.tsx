"use client";
import { useState } from "react";
import Link from "next/link";
export function CustomerHistory({
  items,
}: {
  items: {
    kind: string;
    label: string;
    status: string;
    date: string;
    href: string;
    branch: string;
  }[];
}) {
  const [tab, setTab] = useState("All");
  return (
    <>
      <div role="tablist" aria-label="Customer history">
        {["All", ...new Set(items.map((i) => i.kind))].map((k) => (
          <button
            type="button"
            role="tab"
            aria-selected={tab === k}
            className="secondary"
            key={k}
            onClick={() => setTab(k)}
          >
            {k}
          </button>
        ))}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Record</th>
              <th>Branch</th>
              <th>Date</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {items
              .filter((i) => tab === "All" || i.kind === tab)
              .map((i, n) => (
                <tr key={i.href + n}>
                  <td>
                    <Link href={i.href}>{i.label}</Link>
                  </td>
                  <td>{i.branch}</td>
                  <td>{i.date}</td>
                  <td>{i.status}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!items.length && <p>No accessible history yet.</p>}
    </>
  );
}
