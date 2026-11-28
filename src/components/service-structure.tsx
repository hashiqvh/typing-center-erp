"use client";
import { useState, type ReactNode } from "react";
import { packageTotals, type PackageItem } from "@/lib/service-packages";

export function ServiceStructure({
  kind = "single",
  initial = [],
  children,
}: {
  kind?: string;
  initial?: PackageItem[];
  children: ReactNode;
}) {
  const [type, setType] = useState(kind);
  const [items, setItems] = useState<PackageItem[]>(initial);
  function update(index: number, patch: Partial<PackageItem>) {
    setItems(
      items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }
  let total;
  try {
    total = packageTotals(items);
  } catch {}
  return (
    <div className="full service-structure">
      <label className="field">
        Service type
        <select
          aria-label="Service type"
          name="kind"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          <option value="single">Single service</option>
          <option value="package">Service package</option>
        </select>
      </label>
      <fieldset
        className="single-service-fields"
        hidden={type !== "single"}
        disabled={type !== "single"}
      >
        {children}
      </fieldset>
      {type === "package" && (
        <div className="package-items">
          <input
            type="hidden"
            name="packageItems"
            value={JSON.stringify(items)}
          />
          <p className="muted">
            Add the services included in this package, in processing order.
            Amounts include VAT; choose the tax treatment for each item.
          </p>
          {items.map((item, i) => (
            <div className="package-item" key={i}>
              <label className="field">
                Service {i + 1}
                <input
                  aria-label={`Package item ${i + 1} name`}
                  required
                  maxLength={150}
                  value={item.name}
                  onChange={(e) => update(i, { name: e.target.value })}
                />
              </label>
              <label className="field">
                Amount (AED)
                <input
                  aria-label={`Package item ${i + 1} amount`}
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  value={item.amount}
                  onChange={(e) => update(i, { amount: e.target.value })}
                />
              </label>
              <label className="field">
                Charge type
                <select
                  value={item.category}
                  onChange={(e) =>
                    update(i, {
                      category: e.target.value as PackageItem["category"],
                    })
                  }
                >
                  <option value="government">Government fee</option>
                  <option value="service">Service charge</option>
                  <option value="other">Other charge</option>
                </select>
              </label>
              <label className="field">
                VAT treatment
                <select
                  value={item.taxTreatment}
                  onChange={(e) =>
                    update(i, {
                      taxTreatment: e.target
                        .value as PackageItem["taxTreatment"],
                    })
                  }
                >
                  <option value="standard">Standard 5%</option>
                  <option value="zero">Zero-rated</option>
                  <option value="exempt">Exempt</option>
                  <option value="outside">Outside scope</option>
                </select>
              </label>
              <button
                className="secondary"
                type="button"
                aria-label={`Remove package item ${i + 1}`}
                onClick={() => setItems(items.filter((_, n) => n !== i))}
              >
                Remove
              </button>
            </div>
          ))}
          <button
            className="secondary"
            type="button"
            disabled={items.length >= 30}
            onClick={() =>
              setItems([
                ...items,
                {
                  name: "",
                  amount: "0",
                  category: "service",
                  taxTreatment: "standard",
                },
              ])
            }
          >
            Add package item
          </button>
          <label className="field">
            Estimated amount (subtotal, AED)
            <input
              aria-label="Estimated amount (subtotal, AED)"
              readOnly
              value={total?.subtotal.toFixed(2) ?? ""}
              placeholder="Calculated from package items"
            />
          </label>
          <p aria-live="polite">
            {total
              ? `Subtotal AED ${total.subtotal.toFixed(2)} · Included VAT AED ${total.tax.toFixed(2)} · Total AED ${total.total.toFixed(2)}`
              : "Add at least one complete item to calculate the total."}
          </p>
        </div>
      )}
    </div>
  );
}
