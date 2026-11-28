"use client";
import { useState } from "react";
import { SearchableSelect, type LookupOption } from "./searchable-select";
export function CustomerSelect({
  tenantId,
  initial,
  value,
  onChange,
}: {
  tenantId: string;
  initial: { id: string; name: string }[];
  value?: string;
  onChange?: (id: string, option?: LookupOption) => void;
}) {
  const [selected, setSelected] = useState(value ?? ""),
    [label, setLabel] = useState(
      initial.find((c) => c.id === value)?.name ?? "",
    );
  return (
    <SearchableSelect
      label="Customer"
      name="customerId"
      value={selected}
      selectedLabel={label}
      endpoint={`/t/${tenantId}/lookups?type=customers`}
      onSelect={(row) => {
        setSelected(row.id);
        setLabel(row.name);
        onChange?.(row.id, row);
      }}
    />
  );
}
