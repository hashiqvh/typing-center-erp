import Link from "next/link";
import { tenantAccess } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { branchWhere, checkBranch } from "@/lib/operation-access";
import {
  jobWorkflow,
  completedJobs,
  closedJobs,
  pendingJobs,
} from "@/lib/job-workflow";
import { Panel, Stats, Badge } from "./ui";
export async function JobDashboard({
  tenantId,
  query,
}: {
  tenantId: string;
  query: {
    branch?: string;
    employee?: string;
    status?: string;
    from?: string;
    to?: string;
  };
}) {
  const d = await tenantAccess(
    tenantId,
    "dashboard.view",
    false,
    async (tx, ctx) => {
      if (!can(ctx.role, "jobs.view")) return null;
      if (query.branch) await checkBranch(tx, ctx, query.branch);
      const admin = can(ctx.role, "jobs.assign");
      const where = {
        tenantId,
        parentJobId: null,
        ...branchWhere(ctx),
        ...(query.branch ? { branchId: query.branch } : {}),
        ...(!admin
          ? { assigneeId: ctx.userId }
          : query.employee
            ? { assigneeId: query.employee }
            : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.from || query.to
          ? {
              createdAt: {
                ...(query.from && /^\d{4}-\d{2}-\d{2}$/.test(query.from)
                  ? { gte: new Date(`${query.from}T00:00:00+04:00`) }
                  : {}),
                ...(query.to && /^\d{4}-\d{2}-\d{2}$/.test(query.to)
                  ? { lte: new Date(`${query.to}T23:59:59.999+04:00`) }
                  : {}),
              },
            }
          : {}),
      };
      const [groups, recent, delayed, members] = await Promise.all([
        tx.job.groupBy({ by: ["assigneeId", "status"], where, _count: true }),
        tx.job.findMany({ where, orderBy: { createdAt: "desc" }, take: 8 }),
        tx.job.groupBy({
          by: ["assigneeId"],
          where: {
            ...where,
            status: {
              notIn: closedJobs,
              ...(query.status ? { equals: query.status } : {}),
            },
            dueAt: { lt: new Date() },
          },
          _count: true,
        }),
        tx.membership.findMany({
          where: {
            tenantId,
            ...(!admin ? { userId: ctx.userId } : {}),
            ...(!ctx.role.owner
              ? {
                  OR: [
                    { role: { owner: true } },
                    {
                      branchIds: {
                        hasSome: query.branch
                          ? [query.branch]
                          : ctx.member.branchIds,
                      },
                    },
                  ],
                }
              : {}),
          },
          include: { user: { select: { name: true } }, role: true },
        }),
      ]);
      return {
        admin,
        groups,
        recent,
        delayed,
        members: members.filter((m) => can(m.role, "jobs.manage")),
      };
    },
  );
  if (!d) return null;
  const count = (statuses?: string[]) =>
    d.groups
      .filter((g) => !statuses || statuses.includes(g.status))
      .reduce((n, g) => n + g._count, 0);
  const inProgress = count() - count([...closedJobs, ...pendingJobs]);
  const params = new URLSearchParams(
    Object.entries(query).filter(([, v]) => !!v) as [string, string][],
  );
  if (!d.admin) params.set("mine", "1");
  return (
    <Panel
      className="job-dashboard"
      title={d.admin ? "Job monitoring" : "My Jobs"}
    >
      <form className="search job-filters">
        {query.branch && (
          <input type="hidden" name="branch" value={query.branch} />
        )}
        <label className="field">
          Status
          <select
            name="status"
            aria-label="Job status filter"
            defaultValue={query.status ?? ""}
          >
            <option value="">All statuses</option>
            {jobWorkflow.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        {d.admin && (
          <label className="field">
            Employee
            <select
              name="employee"
              aria-label="Employee"
              defaultValue={query.employee ?? ""}
            >
              <option value="">All employees</option>
              {d.members.map((m) => (
                <option key={m.id} value={m.userId}>
                  {m.user.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          From
          <input type="date" name="from" defaultValue={query.from} />
        </label>
        <label className="field">
          To
          <input type="date" name="to" defaultValue={query.to} />
        </label>
        <button className="secondary">Filter jobs</button>
      </form>
      <Stats
        items={[
          ...(d.admin
            ? [
                {
                  label: "Pending jobs",
                  value: count(pendingJobs),
                  note: "Waiting or on hold",
                },
              ]
            : []),
          {
            label: "Assigned jobs",
            value: count(),
            note: "Within selected filters",
          },
          { label: "In progress", value: inProgress, note: "Active work" },
          {
            label: "Awaiting documents",
            value: count(["Documents Pending", "awaiting_documents"]),
            note: "Documents to collect",
          },
          {
            label: "Completed",
            value: count(completedJobs),
            note: "Completed jobs",
          },
        ]}
      />
      {d.admin && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Assigned</th>
                <th>In progress</th>
                <th>Pending</th>
                <th>Completed</th>
                <th>Overdue</th>
              </tr>
            </thead>
            <tbody>
              {d.members.map((m) => {
                const rows = d.groups.filter((g) => g.assigneeId === m.userId);
                const total = (statuses?: string[]) =>
                  rows
                    .filter((g) => !statuses || statuses.includes(g.status))
                    .reduce((n, g) => n + g._count, 0);
                const p = new URLSearchParams(params);
                p.set("employee", m.userId);
                return (
                  <tr key={m.id}>
                    <td>
                      <Link href={`/t/${tenantId}/jobs?${p}`}>
                        {m.user.name}
                      </Link>
                    </td>
                    <td>{total()}</td>
                    <td>{total() - total([...closedJobs, ...pendingJobs])}</td>
                    <td>{total(pendingJobs)}</td>
                    <td>{total(completedJobs)}</td>
                    <td>
                      {d.delayed.find((g) => g.assigneeId === m.userId)
                        ?._count ?? 0}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="panel-head">
        <h3>Recent {d.admin ? "jobs" : "assigned jobs"}</h3>
        <Link href={`/t/${tenantId}/jobs?${params}`}>View all jobs →</Link>
      </div>
      {d.recent.length ? (
        d.recent.map((j) => (
          <div className="job-recent" key={j.id}>
            <Link href={`/t/${tenantId}/jobs?id=${j.id}`}>{j.title}</Link>
            <Badge>{j.status}</Badge>
            {j.dueAt &&
              !closedJobs.includes(j.status) &&
              j.dueAt < new Date() && <Badge tone="red">Overdue</Badge>}
          </div>
        ))
      ) : (
        <p className="muted">No jobs match these filters.</p>
      )}
    </Panel>
  );
}
