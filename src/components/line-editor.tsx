"use client";
import { SearchableSelect } from "./searchable-select";
import { Fragment, useState, useEffect, useRef } from "react";
import { Trash2 } from "lucide-react";
import { serviceLabel } from "@/lib/service-locations";
import {
  catalogLines,
  itemDescription,
  type ServiceOption,
} from "@/lib/catalog-lines";
import { calculateLines, type BillLine, type LineInput } from "@/lib/billing";
export type { ServiceOption } from "@/lib/catalog-lines";
const blank = (): LineInput => ({
  id: crypto.randomUUID(),
  description: "",
  arabicDescription: "",
  category: "service",
  quantity: "1",
  unitPrice: "0",
  discount: "0",
  taxTreatment: "standard",
  taxInclusive: true,
});
export function LineEditor({
  services,
  initial = [],
  tenantId,
  overallDiscount = "0",
  canDiscount = true,
  canOverride = true,
  branchPrices = [],
  branchId = "",
  serviceDiscountOnly = true,
  vatEnabled = true,
  canManageVat = false,
}: {
  vatEnabled?: boolean;
  canManageVat?: boolean;
  serviceDiscountOnly?: boolean;
  branchPrices?: {
    branchId: string;
    serviceId: string;
    component: string;
    amount: string;
  }[];
  branchId?: string;
  services: ServiceOption[];
  initial?: BillLine[];
  tenantId: string;
  overallDiscount?: string;
  canDiscount?: boolean;
  canOverride?: boolean;
}) {
  const [lines, setLines] = useState<LineInput[]>(
    initial.map((l) => ({ ...l, discount: l.itemDiscount ?? l.discount })),
  );
  const [discount, setDiscount] = useState(overallDiscount);
  const [selected, setSelected] = useState(""),
    [catalog, setCatalog] = useState(services),
    [message, setMessage] = useState("");
  function update(index: number, key: string, value: string | boolean) {
    setLines((old) =>
      old.map((l, i) => (i === index ? { ...l, [key]: value } : l)),
    );
  }
  const visibleLines = lines.map((line) => {
    if (!vatEnabled)
      return { ...line, taxTreatment: "outside" as const, taxInclusive: true };
    const service = catalog.find((s) => s.id === line.serviceId);
    const expected = service
      ? catalogLines(service).find((l) => l.component === line.component)
      : null;
    return {
      ...line,
      taxTreatment:
        expected?.taxTreatment ??
        (!line.serviceId && !canManageVat
          ? ("standard" as const)
          : line.taxTreatment),
      taxInclusive: line.taxInclusive,
    };
  });
  let itemTotals: ReturnType<typeof calculateLines> | undefined;
  let totals: ReturnType<typeof calculateLines> | undefined,
    error = "";
  try {
    if (lines.length) {
      itemTotals = calculateLines(visibleLines);
      totals = calculateLines(visibleLines, discount, serviceDiscountOnly);
    }
  } catch (e) {
    error = e instanceof Error ? e.message : "Check the entered amounts";
  }
  const root = useRef<HTMLDivElement>(null);
  const [pricingBranch, setPricingBranch] = useState(branchId),
    [components, setComponents] = useState<string[]>([]);
  useEffect(() => {
    const form = root.current?.closest("form");
    const listener = (event: Event) => {
      const select = event.target;
      if (!(select instanceof HTMLSelectElement) || select.name !== "branchId")
        return;
      setPricingBranch(select.value);
      setLines((old) =>
        old.map((line) => {
          const service = catalog.find((s) => s.id === line.serviceId);
          if (!service) return line;
          const base = catalogLines(service).find(
            (l) => l.component === line.component,
          );
          if (!base) return line;
          const price =
            base.category === "service"
              ? (branchPrices.find(
                  (p) =>
                    p.branchId === select.value &&
                    p.serviceId === service.id &&
                    p.component === line.component,
                )?.amount ?? base.unitPrice)
              : base.unitPrice;
          return { ...line, unitPrice: price };
        }),
      );
      setMessage(
        "Prices updated for the selected branch. Review discounts before saving.",
      );
    };
    form?.addEventListener("change", listener);
    return () => form?.removeEventListener("change", listener);
  }, [catalog, branchPrices]);
  const selectedService = catalog.find((s) => s.id === selected);
  const selectedLines = selectedService ? catalogLines(selectedService) : [];
  return (
    <div className="full line-editor" ref={root}>
      <input type="hidden" name="lines" value={JSON.stringify(visibleLines)} />
      <input type="hidden" name="overallDiscount" value={discount} />
      <div className="line-toolbar">
        <SearchableSelect
          label="Service or package"
          value={selected}
          selectedLabel={selectedService ? serviceLabel(selectedService) : ""}
          endpoint={`/t/${tenantId}/lookups?type=services`}
          onSelect={(row) => {
            const service = row as unknown as ServiceOption;
            setCatalog((old) => [
              ...old.filter((s) => s.id !== service.id),
              service,
            ]);
            setSelected(service.id);
            setComponents(catalogLines(service).map((l) => l.component!));
          }}
        />
        <button
          className="secondary"
          type="button"
          disabled={!selected || !components.length}
          onClick={() => {
            const service = catalog.find((s) => s.id === selected)!;
            setLines([
              ...lines,
              ...catalogLines(service)
                .filter((l) => components.includes(l.component!))
                .map((l) => ({
                  ...l,
                  unitPrice:
                    l.category === "service"
                      ? (branchPrices.find(
                          (p) =>
                            p.branchId === pricingBranch &&
                            p.serviceId === service.id &&
                            p.component === l.component,
                        )?.amount ?? l.unitPrice)
                      : l.unitPrice,
                  id: crypto.randomUUID(),
                })),
            ]);
            setSelected("");
          }}
        >
          Add service
        </button>
        {canOverride && (
          <button
            className="secondary"
            type="button"
            onClick={() => setLines([...lines, blank()])}
          >
            Add custom line
          </button>
        )}
      </div>
      {selectedService?.kind === "package" && (
        <fieldset className="full">
          <legend>Included services</legend>
          {selectedLines.map((l) => (
            <label className="check" key={l.component}>
              <input
                type="checkbox"
                checked={components.includes(l.component!)}
                onChange={(e) =>
                  setComponents(
                    e.target.checked
                      ? [...components, l.component!]
                      : components.filter((c) => c !== l.component),
                  )
                }
              />
              {l.description} · AED {l.unitPrice}
            </label>
          ))}
        </fieldset>
      )}
      {message && <p role="status">{message}</p>}
      <p className="muted">
        {vatEnabled && "Prices include VAT. "}Overall discount is applied once
        to the subtotal below.
      </p>
      {!lines.length ? (
        <p className="empty">Add a service or package to begin.</p>
      ) : (
        <div className="table-wrap invoice-editor-table">
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th>Qty</th>
                <th>Price (AED)</th>
                <th>Item discount (AED)</th>
                {vatEnabled && <th>VAT</th>}
                <th>Total (AED)</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleLines.map((line, i) => (
                <Fragment key={line.id}>
                  {line.group &&
                    (i === 0 || lines[i - 1].group !== line.group) && (
                      <tr className="package-group">
                        <th colSpan={vatEnabled ? 7 : 6}>{line.group}</th>
                      </tr>
                    )}
                  <tr>
                    <td className="item-description">
                      <input
                        aria-label={`Line ${i + 1} description`}
                        required
                        maxLength={250}
                        value={itemDescription(line)}
                        onChange={(e) =>
                          update(i, "description", e.target.value)
                        }
                      />
                      <details>
                        <summary>Details</summary>
                        <label className="field">
                          Arabic description
                          <input
                            aria-label={`Line ${i + 1} Arabic description`}
                            dir="auto"
                            value={line.arabicDescription ?? ""}
                            onChange={(e) =>
                              update(i, "arabicDescription", e.target.value)
                            }
                          />
                        </label>
                        <label className="field">
                          Charge type
                          <select
                            aria-label={`Line ${i + 1} category`}
                            disabled={!canOverride || Boolean(line.serviceId)}
                            value={line.category}
                            onChange={(e) =>
                              update(i, "category", e.target.value)
                            }
                          >
                            <option value="government">Government</option>
                            <option value="service">Service</option>
                            <option value="other">Other</option>
                          </select>
                        </label>
                      </details>
                    </td>
                    <td>
                      <input
                        aria-label={`Line ${i + 1} quantity`}
                        type="number"
                        min="0.001"
                        step="0.001"
                        required
                        value={line.quantity}
                        onChange={(e) => update(i, "quantity", e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`Line ${i + 1} price`}
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        readOnly={!canOverride || line.category !== "service"}
                        value={line.unitPrice}
                        onChange={(e) => update(i, "unitPrice", e.target.value)}
                      />
                      {vatEnabled && !line.taxInclusive && (
                        <small>Excludes VAT</small>
                      )}
                    </td>
                    <td>
                      <input
                        aria-label={`Line ${i + 1} discount`}
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        readOnly={!canDiscount}
                        value={line.discount ?? "0"}
                        onChange={(e) => update(i, "discount", e.target.value)}
                      />
                    </td>
                    {vatEnabled && (
                      <>
                        <td>
                          <select
                            aria-label={`Line ${i + 1} tax`}
                            disabled={!canManageVat || Boolean(line.serviceId)}
                            value={line.taxTreatment}
                            onChange={(e) =>
                              update(i, "taxTreatment", e.target.value)
                            }
                          >
                            <option value="standard">5%</option>
                            <option value="zero">Zero-rated</option>
                            <option value="exempt">Exempt</option>
                            <option value="outside">Outside scope</option>
                          </select>
                          <small>
                            {line.taxInclusive ? "Included" : "Added"}:{" "}
                            {itemTotals?.lines[i].tax ?? "—"}
                          </small>
                        </td>
                      </>
                    )}
                    <td>{itemTotals?.lines[i].total ?? "—"}</td>
                    <td>
                      <button
                        type="button"
                        className="secondary compact-delete"
                        aria-label={`Remove line ${i + 1}`}
                        title="Remove item"
                        onClick={() =>
                          setLines(lines.filter((_, n) => n !== i))
                        }
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {error && (
        <p role="alert" className="notice error">
          {error.startsWith("[")
            ? "Check item descriptions, amounts and quantities."
            : error}
        </p>
      )}
      <div className="document-summary">
        <label className="field">
          Overall discount (AED)
          <input
            aria-label="Overall discount (AED)"
            type="number"
            min="0"
            step="0.01"
            required
            readOnly={!canDiscount}
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
          />
        </label>
        <dl>
          <div>
            <dt>Subtotal</dt>
            <dd>AED {itemTotals?.total.toFixed(2) ?? "—"}</dd>
          </div>
          <div>
            <dt>Overall discount</dt>
            <dd>− AED {Number(discount || 0).toFixed(2)}</dd>
          </div>
          {vatEnabled && (
            <>
              <div>
                <dt>Net excluding VAT</dt>
                <dd>
                  AED {totals ? totals.total.minus(totals.tax).toFixed(2) : "—"}
                </dd>
              </div>
              <div>
                <dt>VAT after discount</dt>
                <dd>AED {totals?.tax.toFixed(2) ?? "—"}</dd>
              </div>
            </>
          )}
          <div className="grand-total">
            <dt>Amount payable</dt>
            <dd>AED {totals?.total.toFixed(2) ?? "—"}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
export function Allocations({
  invoices,
}: {
  invoices: {
    id: string;
    number: string;
    due: string;
    customerId: string;
    branchId: string;
  }[];
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  return (
    <div className="full">
      <input
        type="hidden"
        name="allocations"
        value={JSON.stringify(
          Object.entries(values)
            .filter(([, amount]) => Number(amount) > 0)
            .map(([invoiceId, amount]) => ({ invoiceId, amount })),
        )}
      />
      <h3>Allocate to invoices</h3>
      <p className="muted">
        Select invoices for the same customer and branch. Leave blank to keep
        the payment as an advance.
      </p>
      {invoices.length ? (
        invoices.map((i) => (
          <label className="allocation-row" key={i.id}>
            <span>
              {i.number}
              <small>AED {i.due} outstanding</small>
            </span>
            <input
              type="number"
              min="0"
              max={i.due}
              step="0.01"
              placeholder="0.00"
              aria-label={`Allocate to ${i.number}`}
              value={values[i.id] ?? ""}
              onChange={(e) => setValues({ ...values, [i.id]: e.target.value })}
            />
          </label>
        ))
      ) : (
        <p className="muted">No outstanding invoices in this view.</p>
      )}
    </div>
  );
}
export function CreditQuantities({ lines }: { lines: BillLine[] }) {
  const [values, setValues] = useState<Record<string, string>>({});
  return (
    <div className="full">
      <input type="hidden" name="quantities" value={JSON.stringify(values)} />
      {lines.map((l) => (
        <label className="allocation-row" key={l.id}>
          <span>
            {l.description}
            <small>Original quantity: {l.quantity}</small>
          </span>
          <input
            aria-label={`Credit quantity ${l.id}`}
            type="number"
            min="0"
            step="0.001"
            max={l.quantity}
            value={values[l.id] ?? ""}
            placeholder="0"
            onChange={(e) => setValues({ ...values, [l.id]: e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}
export function Contacts({
  initial = [],
}: {
  initial?: { name: string; email: string; phone: string }[];
}) {
  const [rows, setRows] = useState(initial);
  return (
    <div className="full">
      <input type="hidden" name="contacts" value={JSON.stringify(rows)} />
      <h3>Company contacts</h3>
      {rows.map((row, i) => (
        <div className="contact-row" key={i}>
          {(["name", "email", "phone"] as const).map((k) => (
            <label className="field" key={k}>
              Contact {k}
              <input
                required={k === "name"}
                type={k === "email" ? "email" : "text"}
                value={row[k]}
                onChange={(e) =>
                  setRows(
                    rows.map((r, j) =>
                      i === j ? { ...r, [k]: e.target.value } : r,
                    ),
                  )
                }
              />
            </label>
          ))}
          <button
            type="button"
            className="text-button"
            onClick={() => setRows(rows.filter((_, j) => j !== i))}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        className="secondary"
        type="button"
        onClick={() => setRows([...rows, { name: "", email: "", phone: "" }])}
      >
        Add contact
      </button>
    </div>
  );
}
