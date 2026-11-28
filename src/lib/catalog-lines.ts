import { packageLines, type PackageItem } from "./service-packages";
import { serviceLabel } from "./service-locations";
import type { LineInput } from "./billing";
export type ServiceOption = {
  id: string;
  name: string;
  arabicName: string;
  location?: string;
  kind?: string;
  packageItems?: PackageItem[];
  governmentFee: string;
  serviceFee: string;
  otherFee: string;
  governmentTax: string;
  serviceTax: string;
  otherTax: string;
};
export function catalogLines(s: ServiceOption): LineInput[] {
  const name = serviceLabel(s);
  if (s.kind === "package")
    return packageLines(s.packageItems ?? [], s.id).map((line, i) => ({
      ...line,
      component: String(i),
      group: name.slice(0, 200),
      taxInclusive: true,
      description: line.description,
    }));
  return (["government", "service", "other"] as const)
    .filter(
      (kind) =>
        Number(s[`${kind}Fee`]) > 0 ||
        (kind === "service" &&
          [s.governmentFee, s.serviceFee, s.otherFee].every(
            (v) => Number(v) === 0,
          )),
    )
    .map((kind) => ({
      id: kind,
      serviceId: s.id,
      component: kind,
      group: name.slice(0, 200),
      taxInclusive: true,
      quantity: "1",
      discount: "0",
      description:
        `${name} — ${kind === "government" ? "Government fee" : kind === "service" ? "Service charge" : "Other charge"}`.slice(
          0,
          250,
        ),
      arabicDescription: s.arabicName,
      category: kind,
      unitPrice: s[`${kind}Fee`],
      taxTreatment: s[`${kind}Tax`] as LineInput["taxTreatment"],
    }));
}

export function itemDescription(line: { description: string; group?: string }) {
  const prefix = line.group ? `${line.group} — ` : "";
  return prefix && line.description.startsWith(prefix)
    ? line.description.slice(prefix.length)
    : line.description;
}
