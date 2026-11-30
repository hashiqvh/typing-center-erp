"use client";
import { useCallback, useState } from "react";
import { Form } from "./form";
import type { savePackage } from "@/app/operations-actions";

const fmt = new Intl.NumberFormat("en-AE", {
  style: "currency",
  currency: "AED",
  minimumFractionDigits: 2,
});
const money = (n: number) => fmt.format(n);

type ServiceOption = {
  id: string;
  name: string;
  location: string;
  total: number;
};

type Props = {
  tenantId: string;
  services: ServiceOption[];
  savePackage: typeof savePackage;
  initial?: {
    id: string;
    name: string;
    arabicName: string;
    serviceIds: string[];
    price: string;
    active: boolean;
  };
};

export function PackageForm({
  tenantId,
  services,
  savePackage,
  initial,
}: Props) {
  const [requestKey] = useState(() =>
    typeof crypto !== "undefined" ? crypto.randomUUID() : Math.random().toString(36),
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(
    initial?.serviceIds ?? [],
  );
  const [customPrice, setCustomPrice] = useState<string>(
    initial?.price ?? "0.00",
  );

  const selectedServices = selectedIds
    .map((id) => services.find((s) => s.id === id))
    .filter(Boolean) as ServiceOption[];

  const sumOfPrices = selectedServices.reduce((acc, s) => acc + s.total, 0);

  const discountPct =
    sumOfPrices > 0
      ? Math.max(
          0,
          ((sumOfPrices - parseFloat(customPrice || "0")) / sumOfPrices) * 100,
        ).toFixed(1)
      : "0.0";

  const toggle = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }, []);

  return (
    <section className="panel" aria-label="Package details">
      <Form
        action={savePackage}
        className="grid-form"
        label={initial ? "Save package" : "Create package"}
      >
        <input type="hidden" name="op" value="package.save" />
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="requestKey" value={requestKey} />
        {initial?.id && (
          <input type="hidden" name="id" value={initial.id} />
        )}
        <input
          type="hidden"
          name="serviceIds"
          value={JSON.stringify(selectedIds)}
        />

        <label className="field">
          Package name
          <input
            type="text"
            name="name"
            defaultValue={initial?.name}
            required
            maxLength={150}
          />
        </label>
        <label className="field">
          Arabic package name
          <input
            type="text"
            name="arabicName"
            defaultValue={initial?.arabicName}
            maxLength={150}
            dir="auto"
          />
        </label>
        <label className="field">
          Status
          <select
            aria-label="Package status"
            name="active"
            defaultValue={initial?.active === false ? "false" : "true"}
          >
            <option value="true">Active</option>
            <option value="false">Archived</option>
          </select>
        </label>

        <div className="field full">
          <span>Included services</span>
          <div className="package-service-list">
            {services.length === 0 && (
              <p className="muted">
                No active services available. Create individual services first.
              </p>
            )}
            {services.map((s) => (
              <label key={s.id} className="check package-service-item">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(s.id)}
                  onChange={() => toggle(s.id)}
                />
                <span className="package-service-name">
                  {s.name}
                  {s.location ? ` · ${s.location}` : ""}
                </span>
                <span className="package-service-price muted">
                  {money(s.total)}
                </span>
              </label>
            ))}
          </div>
          {selectedIds.length === 0 && (
            <small className="muted">Select at least one service.</small>
          )}
        </div>

        {selectedIds.length > 0 && (
          <div className="field full package-price-summary">
            <span>Price summary</span>
            <table className="package-summary-table">
              <tbody>
                {selectedServices.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.name}
                      {s.location ? ` · ${s.location}` : ""}
                    </td>
                    <td className="text-right">{money(s.total)}</td>
                  </tr>
                ))}
                <tr className="summary-total-row">
                  <td>
                    <strong>Sum of individual prices</strong>
                  </td>
                  <td className="text-right">
                    <strong>{money(sumOfPrices)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        <label className="field">
          Custom package price (AED)
          <input
            type="number"
            name="price"
            min={0}
            step={0.01}
            required
            value={customPrice}
            onChange={(e) => setCustomPrice(e.target.value)}
          />
          {selectedIds.length > 0 && sumOfPrices > 0 && (
            <small>
              Discount: <strong>{discountPct}%</strong> off individual prices
            </small>
          )}
        </label>
        <p className="form-guidance">
          <a href={`/t/${tenantId}/services?id=new`}>
            + Add a new individual service
          </a>
        </p>
      </Form>
    </section>
  );
}
