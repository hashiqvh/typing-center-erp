import { PrintButton } from "./print-button";
import { requireUser, tenantAccess } from "@/lib/auth";
import { loadReports, type ReportQuery } from "@/lib/reports";
import { workspaceLinks } from "@/lib/navigation";
import { Shell, Heading, Panel, money } from "./ui";
export async function ReportsPage({
  tenantId,
  query,
}: {
  tenantId: string;
  query: ReportQuery;
}) {
  const user = await requireUser();
  const d = await tenantAccess(tenantId, "finance.view", false, (tx, ctx) =>
    loadReports(tx, ctx, query),
  );
  const t = d.ctx.tenant;
  return (
    <Shell
      name={t.name}
      user={user.name}
      appearance={user.appearance}
      color={t.color}
      links={workspaceLinks(tenantId, d.ctx.role)}
      section="reports"
    >
      <Heading eyebrow="Management" title="Reports">
        <PrintButton />
        <a
          className="secondary"
          href={`/t/${tenantId}/reports-export?${new URLSearchParams({ ...query, from: d.from, to: d.to })}`}
        >
          Export CSV
        </a>
      </Heading>
      <Panel title="Report period">
        <form className="search">
          <label className="field">
            From
            <input type="date" name="from" required defaultValue={d.from} />
          </label>
          <label className="field">
            To
            <input type="date" name="to" required defaultValue={d.to} />
          </label>
          <label className="field">
            Branch
            <select name="branch" defaultValue={query.branch ?? ""}>
              <option value="">All accessible branches</option>
              {d.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Employee
            <select name="employee" defaultValue={query.employee ?? ""}>
              <option value="">All employees</option>
              {d.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          <button>Apply</button>
        </form>
      </Panel>
      {[...new Set(d.rows.map((r) => r.section))].map((section) => (
        <Panel key={section} title={section}>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Description</th>
                  <th>Amount AED</th>
                  <th>Count</th>
                </tr>
              </thead>
              <tbody>
                {d.rows
                  .filter((r) => r.section === section)
                  .map((r) => (
                    <tr key={r.label}>
                      <td>{r.label}</td>
                      <td>
                        {section.startsWith("Application") ||
                        section === "Document expiry"
                          ? "—"
                          : money(Number(r.amount))}
                      </td>
                      <td>{r.count}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ))}
    </Shell>
  );
}
