import { money } from "./ui";
export function ClosingSummary({ snapshot }: { snapshot: unknown }) {
  const s = snapshot as {
    balances: { id: string; name: string; kind: string; balance: string }[];
    movements: { sourceType: string; _sum: { amount: string | null } }[];
    shifts: {
      id: string;
      expected: string;
      counted: string;
      discrepancy: string;
      reason: string;
    }[];
  };
  return (
    <div className="closing-summary">
      <h3>Closing balances</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Account</th>
              <th>Type</th>
              <th>Balance</th>
            </tr>
          </thead>
          <tbody>
            {s.balances.map((a) => (
              <tr key={a.id}>
                <td>{a.name}</td>
                <td>{a.kind}</td>
                <td>{money(Number(a.balance))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Day’s movements</h3>
      {s.movements.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Activity</th>
                <th>Net movement</th>
              </tr>
            </thead>
            <tbody>
              {s.movements.map((m) => (
                <tr key={m.sourceType}>
                  <td>{m.sourceType.replace(/([A-Z])/g, " $1")}</td>
                  <td>{money(Number(m._sum.amount ?? 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No movements on this date.</p>
      )}
      {s.shifts.length > 0 && (
        <>
          <h3>Cash counts</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Expected</th>
                  <th>Counted</th>
                  <th>Difference</th>
                  <th>Explanation</th>
                </tr>
              </thead>
              <tbody>
                {s.shifts.map((c) => (
                  <tr key={c.id}>
                    <td>{money(Number(c.expected))}</td>
                    <td>{money(Number(c.counted))}</td>
                    <td>{money(Number(c.discrepancy))}</td>
                    <td>{c.reason || "Balanced"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
export const approvalLabels: Record<string, string> = {
  expense: "Supplier expense",
  "expense.credit": "Supplier credit",
  "invoice.credit": "Customer credit note",
  "receipt.refund": "Customer refund",
  shift: "Cash shift count",
  closing: "Daily closing",
};
export function ApprovalDetails({
  kind,
  payload,
}: {
  kind: string;
  payload: unknown;
}) {
  if (kind === "closing") return <ClosingSummary snapshot={payload} />;
  const data = payload as Record<string, string>;
  const labels: Record<string, string> = {
    number: "Document",
    description: "Description",
    total: "Total (AED)",
    amount: "Amount (AED)",
    net: "Net credit (AED)",
    tax: "VAT credit (AED)",
    date: "Business date",
    expected: "Expected cash (AED)",
    counted: "Counted cash (AED)",
    discrepancy: "Difference (AED)",
    reason: "Reason",
  };
  return (
    <dl className="approval-details">
      {Object.entries(labels)
        .filter(([key]) => data[key] !== undefined)
        .map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{data[key]}</dd>
          </div>
        ))}
    </dl>
  );
}
