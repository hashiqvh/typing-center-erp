import type { Service } from "@prisma/client";
import { calculateLines, type LineInput } from "@/lib/billing";
import { packageLines, type PackageItem } from "@/lib/service-packages";
import { Panel, Badge, money } from "./ui";

const taxes: Record<string, string> = {
  standard: "Standard 5%",
  zero: "Zero-rated",
  exempt: "Exempt",
  outside: "Outside scope",
};
const charges: Record<string, string> = {
  government: "Government fee",
  service: "Service charge",
  other: "Other charge",
};

export function ServiceDetails({
  service,
  category,
  showCost,
}: {
  service: Service;
  category: string;
  showCost: boolean;
}) {
  const packageService = service.kind === "package";
  const lines = packageService
    ? packageLines(service.packageItems as PackageItem[])
    : (["government", "service", "other"] as const).map((kind, i) => ({
        id: String(i),
        description: charges[kind],
        category: kind,
        quantity: "1",
        unitPrice: service[`${kind}Fee`].toFixed(2),
        discount: "0",
        taxTreatment: service[`${kind}Tax`] as LineInput["taxTreatment"],
      }));
  const totals = calculateLines(
    lines.map((l) => ({ ...l, taxInclusive: true })),
  );
  return (
    <>
      <Panel title="Service details">
        <dl className="service-summary">
          <div>
            <dt>Type</dt>
            <dd>{packageService ? "Service package" : "Single service"}</dd>
          </div>
          <div>
            <dt>Category</dt>
            <dd>{category}</dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd>{service.location || "General / not location-specific"}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <Badge tone={service.active ? "green" : "neutral"}>
                {service.active ? "Active" : "Archived"}
              </Badge>
            </dd>
          </div>
          {service.arabicName && (
            <div>
              <dt>Arabic name</dt>
              <dd dir="auto">{service.arabicName}</dd>
            </div>
          )}
          {!packageService && showCost && (
            <div>
              <dt>Estimated cost</dt>
              <dd>{money(Number(service.estimatedCost))}</dd>
            </div>
          )}
        </dl>
      </Panel>
      <Panel title={packageService ? "Included services" : "Charges"}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Description</th>
                <th>Charge type</th>
                <th>Amount incl. VAT</th>
                <th>VAT treatment</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id}>
                  <td>{line.description}</td>
                  <td>{charges[line.category]}</td>
                  <td>{money(Number(line.unitPrice))}</td>
                  <td>{taxes[line.taxTreatment]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="service-summary service-totals">
          <div>
            <dt>
              {packageService ? "Estimated amount / subtotal" : "Subtotal"}
            </dt>
            <dd>{money(Number(totals.subtotal))}</dd>
          </div>
          <div>
            <dt>Included VAT</dt>
            <dd>{money(Number(totals.tax))}</dd>
          </div>
          <div>
            <dt>Total including VAT</dt>
            <dd>{money(Number(totals.total))}</dd>
          </div>
        </dl>
      </Panel>
      <Panel title="Document requirements">
        {service.checklist.length ? (
          <ul>
            {service.checklist.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">No document requirements specified.</p>
        )}
      </Panel>
    </>
  );
}
