import { PackageForm } from "./package-form";
import { JobStatusFields } from "./job-status-fields";
import { JobDocumentFields } from "./job-document-fields";
import { jobWorkflow, type JobItem } from "@/lib/job-workflow";
import { ApplicantFields } from "./applicant-fields";
import { CustomerHistory } from "./customer-history";
import { workflowSettings } from "@/lib/workflow-settings";
import { WorkingDate } from "./working-date";
import { session } from "@/lib/auth";
import { DocumentCustomer } from "./document-customer";
import { InvoicePaymentFields } from "./invoice-payment-fields";
import { PdfPreview } from "./pdf-preview";
import { catalogLines } from "@/lib/catalog-lines";
import { calculateLines } from "@/lib/billing";
import { ServiceDetails } from "./service-details";
import { serviceLabel } from "@/lib/service-locations";
import { categoryOptions } from "@/lib/service-categories";
import { ServiceStructure } from "./service-structure";
import type { PackageItem } from "@/lib/service-packages";
import { CustomerIdentityFields } from "./customer-identity-fields";
import { CustomerDocuments } from "./customer-documents";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { tenantAccess, requireUser } from "@/lib/auth";
import { sectionPermission, workspaceLinks, sections } from "@/lib/navigation";
import { can, writable } from "@/lib/permissions";
import { loadOperations, type Query } from "@/lib/operations-data";
import { decimal, type BillLine } from "@/lib/billing";
import { transitions } from "@/lib/operation-access";
import {
  operate,
  saveService,
  savePackage,
  createInvoiceJobAction,
} from "@/app/operations-actions";
import { Form } from "./form";
import { CustomerSelect } from "./customer-select";
import { PaymentEntry } from "./payment-entry";
import {
  LineEditor,
  Allocations,
  CreditQuantities,
  Contacts,
} from "./line-editor";
import {
  Shell,
  Heading,
  Panel,
  Badge,
  Field,
  Hidden,
  Stats,
  money,
  dates,
  dateInput,
} from "./ui";
export async function OperationsPage({
  tenantId,
  section,
  query,
}: {
  tenantId: string;
  section: string;
  query: Query;
}) {
  const user = await requireUser();
  const currentSession = await session();
  // Resolve the alternative draft-only entry permission without trusting the browser.
  const role = await tenantAccess(
    tenantId,
    "dashboard.view",
    false,
    async (_, ctx) => ctx.role,
  );
  const data = await tenantAccess(
    tenantId,
    sectionPermission(role, section),
    false,
    (tx, ctx) => loadOperations(tx, ctx, section, query),
  );
  const { ctx, customer, service, pkg, job, bill, receipt } = data,
    t = ctx.tenant,
    editable = writable(t);
  const base = `/t/${tenantId}/${section}`;
  const creating = query.id === "new";
  const entryBranch =
    bill?.branchId ??
    query.branch ??
    (data.branches.length === 1
      ? data.branches[0].id
      : ctx.role.owner
        ? data.branches[0]?.id
        : "");
  const needsEntryBranch = !ctx.role.owner && !entryBranch;
  const selected = customer || service || pkg || job || bill || receipt;
  const fields = (op: string, recordId?: string) => (
    <>
      <Hidden name="op" value={op} />
      <Hidden name="tenantId" value={tenantId} />
      <Hidden name="requestKey" value={randomUUID()} />
      {recordId && <Hidden name="id" value={recordId} />}
    </>
  );
  const customerSelect = (value?: string) => (
    <CustomerSelect
      tenantId={tenantId}
      initial={data.customers
        .filter((c) => c.active || c.id === value)
        .map((c) => ({ id: c.id, name: c.name }))}
      value={value}
    />
  );
  const branchSelect = (value?: string) => (
    <label className="field">
      Branch
      <select
        aria-label="Branch"
        name="branchId"
        defaultValue={value ?? query.branch ?? data.branches[0]?.id}
        required
      >
        {data.branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </label>
  );
  const assigneeSelect = (value?: string) => (
    <label className="field">
      Assigned to
      <select
        aria-label="Assigned to"
        name="assigneeId"
        defaultValue={value ?? ctx.userId}
        required
      >
        {data.assignees
          .filter(
            (m) => can(ctx.role, "jobs.assign") || m.userId === ctx.userId,
          )
          .map((m) => (
            <option key={m.id} value={m.userId}>
              {m.user.name}
            </option>
          ))}
      </select>
    </label>
  );
  const categories = categoryOptions(data.categories);
  const services = data.services
    .filter((s) => s.active)
    .map((s) => ({
      id: s.id,
      kind: s.kind,
      packageItems: s.packageItems as PackageItem[],
      name: s.name,
      location: s.location,
      arabicName: s.arabicName,
      governmentFee: s.governmentFee.toFixed(2),
      serviceFee: s.serviceFee.toFixed(2),
      otherFee: s.otherFee.toFixed(2),
      governmentTax: s.governmentTax,
      serviceTax: s.serviceTax,
      otherTax: s.otherTax,
    }));
  const due = (id: string, total: (typeof data.invoices)[number]["total"]) =>
    decimal(total)
      .minus(
        data.credits
          .filter((c) => c.parentId === id)
          .reduce((n, c) => n.plus(c.total), decimal(0)),
      )
      .minus(
        data.allocations
          .filter((a) => a.invoiceId === id)
          .reduce((n, a) => n.plus(a.amount), decimal(0)),
      );
  const available = (r: (typeof data.receipts)[number]) =>
    decimal(r.amount)
      .minus(
        data.allocations
          .filter((a) => a.receiptId === r.id)
          .reduce((n, a) => n.plus(a.amount), decimal(0)),
      )
      .minus(
        data.adjustments
          .filter((a) => a.receiptId === r.id)
          .reduce((n, a) => n.plus(a.amount), decimal(0)),
      )
      .minus(reserved(r.id));
  const reserved = (id: string) =>
    data.refundReservations
      .filter((r) => r.targetId === id)
      .reduce(
        (n, r) => n.plus(String((r.payload as { amount: string }).amount)),
        decimal(0),
      );
  const allocatable = data.invoices
    .map((i) => ({
      id: i.id,
      number: i.number!,
      due: due(i.id, i.total).toFixed(2),
      customerId: i.customerId,
      branchId: i.branchId,
    }))
    .filter((i) => Number(i.due) > 0);
  const name = (id: string) =>
    data.customers.find((c) => c.id === id)?.name ?? "Customer";
  const branchName = (id: string) =>
    data.branches.find((b) => b.id === id)?.name ?? "Branch";
  const permission = {
    customers: "customers.create",
    services: "services.manage",
    jobs: "jobs.manage",
    quotations: "quotes.create",
    invoices: "invoices.draft",
    payments: "payments.collect",
  } as const;
  const createLabels = {
    customers: "New customer",
    services: "New service",
    jobs: "New job",
    quotations: "New quotation",
    invoices: "New invoice",
    payments: "Record payment",
  };
  const pdf = (kind: string, id: string) =>
    `/t/${tenantId}/print/${kind}/${id}`;
  const assetsPanel = (customerId: string, jobId?: string) => (
    <Panel
      title="Documents"
      description="Private PDF, PNG, and JPEG files. Maximum 5 MB per file."
    >
      {data.assets.length ? (
        <div className="document-list">
          {data.assets.map((a) => (
            <div key={a.id}>
              <a href={`/t/${tenantId}/files/${a.id}`}>{a.name} ↓</a>
              <small>
                {(a.size / 1024).toFixed(0)} KB
                {a.expiresAt && ` · Expires ${dates(a.expiresAt)}`}
              </small>
              {a.expiresAt &&
                a.expiresAt < new Date(Date.now() + 30 * 86400000) && (
                  <Badge tone={a.expiresAt < new Date() ? "red" : "amber"}>
                    {a.expiresAt < new Date() ? "Expired" : "Expiring soon"}
                  </Badge>
                )}
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">No documents attached.</p>
      )}
      {can(ctx.role, "documents.upload") && (
        <Form
          action={operate}
          disabled={!editable}
          label="Upload document"
          className="grid-form"
        >
          {fields("asset.upload")}
          <Hidden name="customerId" value={customerId} />
          <label className="field">
            Document type
            <select name="documentType">
              <option value="passport">Passport</option>
              <option value="emirates_id">Emirates ID</option>
              <option value="visa">Visa</option>
              <option value="application">Application form</option>
              <option value="receipt">Government receipt</option>
              <option value="approval">Approval / final document</option>
              <option value="other">Other</option>
            </select>
          </label>
          {jobId && (
            <>
              <Hidden name="jobId" value={jobId} />
              <JobDocumentFields items={(job?.items ?? []) as JobItem[]} />
            </>
          )}
          <label className="field">
            Document
            <input
              name="file"
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              required
            />
          </label>
          <Field
            label="Expiry date"
            name="expiresAt"
            type="date"
            required={false}
          />
        </Form>
      )}
    </Panel>
  );
  return (
    <Shell
      name={t.name}
      user={user.name}
      appearance={user.appearance}
      color={t.color}
      logo={t.logo ? `/t/${tenantId}/logo` : undefined}
      section={section}
      links={workspaceLinks(tenantId, ctx.role)}
    >
      <Heading
        eyebrow="OPERATIONS"
        title={
          creating && section === "services" && query.tab === "packages"
            ? "New Package"
            : creating
              ? createLabels[section as keyof typeof createLabels]
              : (customer?.name ??
                service?.name ??
                pkg?.name ??
                sections.find((s) => s.key === section)!.label)
        }
      >
        {section === "services" &&
          service?.active &&
          query.edit !== "1" &&
          editable &&
          can(ctx.role, "quotes.create") && (
            <Link
              className="primary"
              href={`/t/${tenantId}/quotations?id=new&serviceId=${service.id}`}
            >
              Create quotation
            </Link>
          )}
        {section === "services" &&
          service &&
          query.edit !== "1" &&
          editable &&
          can(ctx.role, "services.manage") && (
            <Link className="primary" href={`${base}?id=${service.id}&edit=1`}>
              Edit service
            </Link>
          )}
        {section === "services" &&
          pkg &&
          query.tab === "packages" &&
          editable &&
          can(ctx.role, "services.manage") && (
            <Link
              className="primary"
              href={`${base}?tab=packages&id=${pkg.id}`}
            >
              Edit package
            </Link>
          )}
        {creating || selected ? (
          <Link
            href={
              query.tab === "packages"
                ? `${base}?tab=packages`
                : base
            }
            className="secondary"
          >
            ← Back to{" "}
            {sections.find((s) => s.key === section)!.label.toLowerCase()}
          </Link>
        ) : (
          can(ctx.role, permission[section as keyof typeof permission]) &&
          editable && (
            <>
              <Link className="primary" href={`${base}?id=new`}>
                {createLabels[section as keyof typeof createLabels]}
              </Link>
              {section === "services" &&
                can(ctx.role, "services.manage") && (
                  <Link
                    className="primary"
                    href={`${base}?tab=packages&id=new`}
                  >
                    New Package
                  </Link>
                )}
            </>
          )
        )}
      </Heading>
      {!editable && (
        <p className="notice warning">
          Your subscription has expired. This workspace is read-only.
        </p>
      )}
      {!creating && !selected && (
        <>
          {section === "services" && (
            <div className="tab-bar">
              <Link
                href={`${base}`}
                className={
                  !query.tab || query.tab === "services" ? "active" : ""
                }
              >
                Individual Services
              </Link>
              <Link
                href={`${base}?tab=packages`}
                className={query.tab === "packages" ? "active" : ""}
              >
                Packages
              </Link>
            </div>
          )}
          <Panel
            title={section === "services" ? undefined : "All records"}
            className="records-panel"
          >
            <form className="search operation-search">
              <input
                name="q"
                aria-label="Search records"
                placeholder="Search by name or reference…"
                defaultValue={query.q}
              />
              {section === "jobs" && (
                <>
                  <select
                    name="status"
                    aria-label="Filter by job status"
                    defaultValue={query.status ?? ""}
                  >
                    <option value="">All statuses</option>
                    {jobWorkflow.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                  {can(ctx.role, "jobs.assign") && (
                    <select
                      name="employee"
                      aria-label="Filter by employee"
                      defaultValue={query.employee ?? ""}
                    >
                      <option value="">All employees</option>
                      {data.assignees.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.user.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="date"
                    name="from"
                    aria-label="Jobs from date"
                    defaultValue={query.from}
                  />
                  <input
                    type="date"
                    name="to"
                    aria-label="Jobs to date"
                    defaultValue={query.to}
                  />
                </>
              )}
              {section === "services" && (
                <select
                  name="category"
                  aria-label="Filter by category"
                  defaultValue={query.category ?? ""}
                >
                  <option value="">All categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}
              {!["customers", "services"].includes(section) && (
                <select
                  name="branch"
                  aria-label="Filter by branch"
                  defaultValue={query.branch ?? ""}
                >
                  <option value="">All accessible branches</option>
                  {data.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
              <button className="secondary">Search</button>
            </form>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {(section === "customers"
                      ? ["Customer", "Type", "Contact", "Status"]
                      : section === "services" && query.tab === "packages"
                        ? ["Package", "Services", "Custom Price", "Status"]
                        : section === "services"
                        ? ["Service", "Category", "Price incl. VAT", "Status"]
                        : section === "jobs"
                          ? ["Job", "Customer", "Branch", "Status", "Due"]
                          : section === "payments"
                            ? [
                                "Receipt",
                                "Customer",
                                "Branch",
                                "Received",
                                "Available advance",
                              ]
                            : [
                                "Document",
                                "Customer",
                                "Branch",
                                "Status",
                                "Date Created",
                                "Total",
                                "Outstanding",
                                "Actions",
                              ]
                    ).map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rowsCustomers.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Link href={`${base}?id=${c.id}`}>
                          <strong>{c.name}</strong>
                          <small dir="auto">{c.arabicName}</small>
                        </Link>
                      </td>
                      <td>{c.kind}</td>
                      <td>{c.phone || c.email || "—"}</td>
                      <td>
                        <Badge tone={c.active ? "green" : "neutral"}>
                          {c.active ? "Active" : "Archived"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                  {section === "services" && query.tab !== "packages" && data.rowsServices.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <Link href={`${base}?id=${s.id}`}>
                          <strong>{serviceLabel(s)}</strong>
                          <small dir="auto">
                            {s.kind === "package"
                              ? `Package · ${(s.packageItems as PackageItem[]).length} services`
                              : "Single service"}
                            {s.arabicName ? ` · ${s.arabicName}` : ""}
                          </small>
                        </Link>
                      </td>
                      <td>
                        {categories.find((c) => c.id === s.categoryId)?.label ??
                          s.category}
                      </td>
                      <td>
                        {money(
                          Number(
                            s.governmentFee.plus(s.serviceFee).plus(s.otherFee),
                          ),
                        )}
                      </td>
                      <td>
                        <Badge tone={s.active ? "green" : "neutral"}>
                          {s.active ? "Active" : "Archived"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                  {section !== "services" && data.rowsServices.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <Link href={`${base}?id=${s.id}`}>
                          <strong>{serviceLabel(s)}</strong>
                          <small dir="auto">
                            {s.kind === "package"
                              ? `Package · ${(s.packageItems as PackageItem[]).length} services`
                              : "Single service"}
                            {s.arabicName ? ` · ${s.arabicName}` : ""}
                          </small>
                        </Link>
                      </td>
                      <td>
                        {categories.find((c) => c.id === s.categoryId)?.label ??
                          s.category}
                      </td>
                      <td>
                        {money(
                          Number(
                            s.governmentFee.plus(s.serviceFee).plus(s.otherFee),
                          ),
                        )}
                      </td>
                      <td>
                        <Badge tone={s.active ? "green" : "neutral"}>
                          {s.active ? "Active" : "Archived"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                  {section === "services" && query.tab === "packages" && data.rowsPackages.map((pkg) => (
                    <tr key={pkg.id}>
                      <td>
                        <Link href={`${base}?tab=packages&id=${pkg.id}`}>
                          <strong>{pkg.name}</strong>
                          {pkg.arabicName && (
                            <small dir="auto">{pkg.arabicName}</small>
                          )}
                        </Link>
                      </td>
                      <td>
                        {(pkg.serviceIds as string[]).length} service
                        {(pkg.serviceIds as string[]).length !== 1 ? "s" : ""}
                      </td>
                      <td>{money(Number(pkg.price))}</td>
                      <td>
                        <Badge tone={pkg.active ? "green" : "neutral"}>
                          {pkg.active ? "Active" : "Archived"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                  {data.jobs.map((j) => (
                    <tr key={j.id}>
                      <td>
                        <Link href={`${base}?id=${j.id}`}>
                          <strong>{j.title}</strong>
                          <small>{j.reference || j.id.slice(-8)}</small>
                        </Link>
                      </td>
                      <td>{name(j.customerId)}</td>
                      <td>{branchName(j.branchId)}</td>
                      <td>
                        <Badge
                          tone={j.status === "completed" ? "green" : "neutral"}
                        >
                          {j.status.replaceAll("_", " ")}
                        </Badge>
                      </td>
                      <td>{j.dueAt ? dates(j.dueAt) : "—"}</td>
                    </tr>
                  ))}
                  {data.bills.map((b) => {
                    const status =
                      b.kind === "quote" &&
                      b.status === "issued" &&
                      b.dueAt &&
                      b.dueAt < new Date()
                        ? "expired"
                        : b.status;
                    const balance =
                      b.kind === "invoice" && b.status === "issued"
                        ? due(b.id, b.total)
                        : null;
                    return (
                      <tr key={b.id}>
                        <td>
                          <Link href={`${base}?id=${b.id}`}>
                            <strong>{b.number ?? "Draft"}</strong>
                            <small>
                              {b.kind === "credit"
                                ? "Credit note"
                                : `Version ${b.version}`}
                            </small>
                          </Link>
                        </td>
                        <td>{name(b.customerId)}</td>
                        <td>{branchName(b.branchId)}</td>
                        <td>
                          <Badge
                            tone={
                              status === "issued" || status === "accepted"
                                ? "green"
                                : "neutral"
                            }
                          >
                            {status}
                            {balance?.eq(0)
                              ? " · paid"
                              : balance && balance.lt(b.total)
                                ? " · part paid"
                                : ""}
                          </Badge>
                        </td>
                        <td>{dates(b.createdAt)}</td>
                        <td>{money(Number(b.total))}</td>
                        <td>
                          {balance !== null ? money(Number(balance)) : "—"}
                        </td>
                        {section === "invoices" && (
                          <td className="row-actions">
                            <details>
                              <summary>Actions</summary>
                              <div className="actions-menu">
                                {b.status === "issued" &&
                                  can(ctx.role, "payments.collect") && (
                                    <Link
                                      href={`/t/${tenantId}/payments?id=new`}
                                    >
                                      Add Payment Entry
                                    </Link>
                                  )}
                                {can(ctx.role, "invoices.draft") &&
                                  editable && (
                                    <Form
                                      action={operate}
                                      label="Clone Invoice"
                                    >
                                      {fields("document.clone", b.id)}
                                    </Form>
                                  )}
                                {b.status === "issued" &&
                                  can(ctx.role, "invoices.cancel") &&
                                  editable && (
                                    <details className="inline-cancel">
                                      <summary>Cancel Invoice</summary>
                                      <Form
                                        action={operate}
                                        label="Confirm Cancellation"
                                      >
                                        {fields("invoice.cancel", b.id)}
                                        <Field
                                          label="Cancellation reason"
                                          name="reason"
                                        />
                                        <label className="field">
                                          Existing payments
                                          <select name="settlement">
                                            <option value="credit">
                                              Retain as customer credit
                                            </option>
                                            <option value="refund">
                                              Request refund approval
                                            </option>
                                          </select>
                                        </label>
                                      </Form>
                                    </details>
                                  )}
                                {b.status === "issued" &&
                                  can(ctx.role, "jobs.manage") &&
                                  editable &&
                                  !data.jobs.some(
                                    (j) => j.billId === b.id && !j.parentJobId,
                                  ) && (
                                    <Link
                                      href={`${base}?id=${b.id}`}
                                    >
                                      Create Job
                                    </Link>
                                  )}
                                {b.status === "issued" &&
                                  can(ctx.role, "jobs.view") &&
                                  data.jobs.some(
                                    (j) => j.billId === b.id && !j.parentJobId,
                                  ) && (
                                    <Link
                                      href={`/t/${tenantId}/jobs?id=${data.jobs.find((j) => j.billId === b.id && !j.parentJobId)!.id}`}
                                    >
                                      View Job
                                    </Link>
                                  )}
                              </div>
                            </details>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {data.receipts.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link href={`${base}?id=${r.id}`}>
                          <strong>{r.number}</strong>
                          <small>{r.reference}</small>
                        </Link>
                      </td>
                      <td>{name(r.customerId)}</td>
                      <td>{branchName(r.branchId)}</td>
                      <td>{money(Number(r.amount))}</td>
                      <td>{money(Number(available(r)))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.count === 0 && (
                <div className="empty">
                  No records yet.{" "}
                  {can(ctx.role, permission[section as keyof typeof permission])
                    ? "Create your first record to get started."
                    : "Records will appear here when your team adds them."}
                </div>
              )}
            </div>
            <div className="pagination">
              <span>
                {data.count} records · Page {data.page}
              </span>
              {data.page > 1 && (
                <Link
                  href={`${base}?${new URLSearchParams({ ...query, page: String(data.page - 1) })}`}
                >
                  ← Previous
                </Link>
              )}
              {data.page * 50 < data.count && (
                <Link
                  href={`${base}?${new URLSearchParams({ ...query, page: String(data.page + 1) })}`}
                >
                  Next →
                </Link>
              )}
            </div>
          </Panel>
          {["quotations", "invoices", "payments"].includes(section) && (
            <p className="muted">
              All amounts are in AED. Payments and job progress are tracked
              separately.
            </p>
          )}
        </>
      )}
      {section === "customers" && (creating || customer) && (
        <>
          <section
            className="panel customer-form-panel"
            aria-label="Customer details"
          >
            <Form
              action={operate}
              disabled={
                !editable ||
                !can(ctx.role, customer ? "customers.edit" : "customers.create")
              }
              className="grid-form"
              label={customer ? "Save customer" : "Create customer"}
            >
              {fields(
                customer ? "customer.edit" : "customer.save",
                customer?.id,
              )}
              <CustomerIdentityFields
                initialKind={customer?.kind}
                name={customer?.name}
              />
              <Field
                label="Arabic name"
                name="arabicName"
                value={customer?.arabicName}
                required={false}
              />
              <Field
                label="Email (optional)"
                name="email"
                type="email"
                value={customer?.email}
                required={false}
              />
              <Field
                label="Phone"
                name="phone"
                value={customer?.phone}
                required={!customer}
              />
              <Field
                label="Address"
                name="address"
                value={customer?.address}
                required={false}
              />
              <Field
                label="Customer TRN"
                name="taxNumber"
                value={customer?.taxNumber}
                required={false}
              />
              {can(ctx.role, "documents.view") && (
                <Field
                  label="Identification reference (optional)"
                  name="identification"
                  value={customer?.identification}
                  required={false}
                />
              )}
              <label className="field">
                Linked company
                <select
                  aria-label="Linked company"
                  name="companyId"
                  defaultValue={customer?.companyId ?? query.company ?? ""}
                >
                  <option value="">None</option>
                  {data.customers
                    .filter(
                      (c) => c.kind === "company" && c.id !== customer?.id,
                    )
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="field">
                Status
                <select
                  aria-label="Customer status"
                  name="active"
                  defaultValue={customer?.active === false ? "false" : "true"}
                >
                  <option value="true">Active</option>
                  <option value="false">Archived</option>
                </select>
              </label>
              <label className="field full">
                Notes
                <textarea
                  name="notes"
                  defaultValue={customer?.notes}
                  maxLength={3000}
                />
              </label>
              {!customer && (
                <label className="check full">
                  <input type="checkbox" name="confirmDuplicate" />I reviewed
                  possible duplicates and this is a different person.
                </label>
              )}
              <Contacts
                initial={
                  (customer?.contacts ?? []) as {
                    name: string;
                    email: string;
                    phone: string;
                  }[]
                }
              />
            </Form>
          </section>
          {customer?.kind === "company" && (
            <Panel
              title="Company employees / applicants"
              description="Register each person as an individual and link them to this company. Their passport, visa and Emirates ID stay on their own profile."
            >
              {data.companyEmployees.map((p) => (
                <p key={p.id}>
                  <Link href={`/t/${tenantId}/customers?id=${p.id}`}>
                    {p.name}
                  </Link>{" "}
                  · {p.phone} · {p.active ? "Active" : "Archived"}
                </p>
              ))}
              <Link
                className="secondary"
                href={`/t/${tenantId}/customers?id=new&company=${customer.id}`}
              >
                Register an employee
              </Link>
            </Panel>
          )}
          {customer && (
            <Panel
              title="Customer history"
              description="Recent records from branches and modules you can access."
            >
              <CustomerHistory items={data.customerHistory} />
            </Panel>
          )}
          {customer && (
            <Panel
              title="Applicants"
              description="Each new invoice belongs to one applicant. The paying customer may have several family members or employees."
            >
              {data.applicants.map((a) => (
                <details key={a.id}>
                  <summary>
                    {a.name} · {a.relationship}
                  </summary>
                  {can(ctx.role, "customers.edit") && (
                    <Form action={operate} label="Save applicant">
                      {fields("applicant.save", a.id)}
                      <Hidden name="customerId" value={customer.id} />
                      <ApplicantFields
                        value={{
                          name: a.name,
                          relationship: a.relationship,
                          phone: a.phone,
                          details: a.details,
                          ...(can(ctx.role, "documents.view")
                            ? { passport: a.passport, emiratesId: a.emiratesId }
                            : {}),
                        }}
                        identity={can(ctx.role, "documents.view")}
                        company={customer.kind === "company"}
                      />
                    </Form>
                  )}
                </details>
              ))}
              {can(ctx.role, "customers.edit") && (
                <details>
                  <summary>Add applicant</summary>
                  <Form
                    action={operate}
                    className="grid-form"
                    label="Add applicant"
                  >
                    {fields("applicant.save")}
                    <Hidden name="customerId" value={customer.id} />
                    <ApplicantFields
                      identity={can(ctx.role, "documents.view")}
                      company={customer.kind === "company"}
                    />
                  </Form>
                </details>
              )}
            </Panel>
          )}
          {customer && can(ctx.role, "customers.delete") && (
            <details className="panel">
              <summary>Delete unlinked customer</summary>
              <Form action={operate} label="Delete customer">
                {fields("customer.delete", customer.id)}
                <label className="check">
                  <input name="confirmed" type="checkbox" required />
                  Permanently delete this profile. Profiles with linked records
                  must be archived instead.
                </label>
              </Form>
            </details>
          )}
          {customer && can(ctx.role, "documents.view") && (
            <CustomerDocuments
              tenantId={tenantId}
              customerId={customer.id}
              company={customer.kind === "company"}
              documents={data.customerDocuments}
              assets={data.assets}
              editable={editable && can(ctx.role, "documents.upload")}
            />
          )}
          {customer &&
            can(ctx.role, "documents.view") &&
            assetsPanel(customer.id)}
          {customer && can(ctx.role, "payments.view") && (
            <Panel
              title="Customer statement"
              description="All transactions in your accessible branches. Invoice balances and unallocated advances are shown separately."
            >
              <Stats
                items={[
                  {
                    label: "Invoiced",
                    value: money(
                      Number(
                        data.invoices.reduce(
                          (a, b) => a.plus(b.total),
                          decimal(0),
                        ),
                      ),
                    ),
                    note: "Issued invoices",
                  },
                  {
                    label: "Credit notes",
                    value: money(
                      Number(
                        data.credits.reduce(
                          (a, b) => a.plus(b.total),
                          decimal(0),
                        ),
                      ),
                    ),
                    note: "Reductions to invoiced amounts",
                  },
                  {
                    label: "Outstanding invoices",
                    value: money(
                      Number(
                        data.invoices.reduce(
                          (a, b) => a.plus(due(b.id, b.total)),
                          decimal(0),
                        ),
                      ),
                    ),
                    note: "After credits and allocations",
                  },
                  {
                    label: "Available advances",
                    value: money(
                      Number(
                        data.receipts.reduce(
                          (a, r) => a.plus(available(r)),
                          decimal(0),
                        ),
                      ),
                    ),
                    note: "Unallocated funds, less refunds",
                  },
                ]}
              />
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Document</th>
                      <th>Type</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ...data.invoices.map((b) => ({
                        id: b.id,
                        date: b.issuedAt!,
                        number: b.number!,
                        type: "Invoice",
                        amount: b.total.toFixed(2),
                        href: `/t/${tenantId}/invoices?id=${b.id}`,
                      })),
                      ...data.credits.map((b) => ({
                        id: b.id,
                        date: b.issuedAt!,
                        number: b.number!,
                        type: "Credit note",
                        amount: `-${b.total.toFixed(2)}`,
                        href: `/t/${tenantId}/invoices?id=${b.id}`,
                      })),
                      ...data.receipts.map((r) => ({
                        id: r.id,
                        date: r.paidAt,
                        number: r.number,
                        type: "Payment",
                        amount: `-${r.amount.toFixed(2)}`,
                        href: `/t/${tenantId}/payments?id=${r.id}`,
                      })),
                      ...data.adjustments.map((a) => ({
                        id: a.id,
                        date: a.createdAt,
                        number: a.number,
                        type: a.kind,
                        amount: a.amount.toFixed(2),
                        href: `/t/${tenantId}/payments?id=${a.receiptId}`,
                      })),
                    ]
                      .sort((a, b) => a.date.getTime() - b.date.getTime())
                      .map((row) => (
                        <tr key={row.id}>
                          <td>{dates(row.date)}</td>
                          <td>
                            <Link href={row.href}>{row.number}</Link>
                          </td>
                          <td>{row.type}</td>
                          <td>{money(Number(row.amount))}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}
        </>
      )}
      {section === "services" && service && query.edit !== "1" && (
        <ServiceDetails
          service={service}
          category={
            categories.find((c) => c.id === service.categoryId)?.label ??
            service.category
          }
          showCost={can(ctx.role, "costs.view")}
        />
      )}
      {section === "services" &&
        query.tab !== "packages" &&
        (creating || (service && query.edit === "1")) && (
          <section className="panel" aria-label="Service details">
            <p className="form-guidance">
              Choose the appropriate VAT treatment for each charge. Government
              fees are not automatically exempt.
            </p>
            <Form
              action={saveService}
              disabled={!editable || !can(ctx.role, "services.manage")}
              className="grid-form"
              label={service ? "Save service" : "Create service"}
            >
              {fields("service.save", service?.id)}
              <Field label="Service name" name="name" value={service?.name} />
              <label className="field">
                Service location
                <select
                  aria-label="Service location"
                  name="locationId"
                  defaultValue={service?.locationId ?? ""}
                >
                  <option value="">General / not location-specific</option>
                  {data.locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </select>
                <Link href={`/t/${tenantId}/service-locations`}>
                  Manage locations
                </Link>
                <small>
                  Use a separate service or package for each location’s prices.
                </small>
              </label>

              <Field
                label="Arabic service name"
                name="arabicName"
                value={service?.arabicName}
                required={false}
              />
              <label className="field">
                Category
                <select
                  aria-label="Category"
                  name="categoryId"
                  defaultValue={service?.categoryId ?? ""}
                  required
                >
                  <option value="">Choose category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <Link href={`/t/${tenantId}/service-categories`}>
                  Manage categories
                </Link>
              </label>
              <label className="field">
                Status
                <select
                  aria-label="Service status"
                  name="active"
                  defaultValue={service?.active === false ? "false" : "true"}
                >
                  <option value="true">Active</option>
                  <option value="false">Archived</option>
                </select>
              </label>
              <ServiceStructure
                key={service?.id ?? "new"}
                kind={service?.kind}
                initial={service?.packageItems as PackageItem[] | undefined}
              >
                {(["government", "service", "other"] as const).map((kind) => (
                  <div className="charge-pair" key={kind}>
                    <Field
                      label={`${kind === "government" ? "Government fee" : kind === "service" ? "Service charge" : "Other charge"} (AED)`}
                      name={`${kind}Fee`}
                      value={service?.[`${kind}Fee`].toFixed(2) ?? "0"}
                      type="number"
                      min={0}
                    />
                    <label className="field">
                      VAT treatment
                      <select
                        aria-label={`${kind} VAT treatment`}
                        name={`${kind}Tax`}
                        defaultValue={
                          service?.[`${kind}Tax`] ??
                          (kind === "government" ? "outside" : "standard")
                        }
                      >
                        <option value="standard">Standard 5%</option>
                        <option value="zero">Zero-rated</option>
                        <option value="exempt">Exempt</option>
                        <option value="outside">Outside scope</option>
                      </select>
                    </label>
                  </div>
                ))}
                {can(ctx.role, "costs.view") && (
                  <Field
                    label="Estimated cost (AED)"
                    name="estimatedCost"
                    type="number"
                    min={0}
                    value={service?.estimatedCost.toFixed(2) ?? "0"}
                  />
                )}
              </ServiceStructure>
              <label className="field full">
                Document checklist (one requirement per line)
                <textarea
                  name="checklist"
                  defaultValue={service?.checklist.join("\n")}
                  maxLength={2000}
                />
              </label>
            </Form>
          </section>
        )}
      {section === "services" &&
        query.tab === "packages" &&
        (creating || pkg) &&
        editable &&
        can(ctx.role, "services.manage") && (
          <PackageForm
            tenantId={tenantId}
            services={data.services.filter((s) => s.kind !== "package").map((s) => ({
              id: s.id,
              name: s.name,
              location: s.location,
              total:
                Number(s.governmentFee) +
                Number(s.serviceFee) +
                Number(s.otherFee),
            }))}
            savePackage={savePackage}
            fields={fields}
            initial={
              pkg
                ? {
                    id: pkg.id,
                    name: pkg.name,
                    arabicName: pkg.arabicName,
                    serviceIds: pkg.serviceIds as string[],
                    price: pkg.price.toFixed(2),
                    active: pkg.active,
                  }
                : undefined
            }
          />
        )}
      {section === "services" &&
        query.tab === "packages" &&
        pkg &&
        can(ctx.role, "services.manage") &&
        editable && (
          <details className="panel">
            <summary>Delete package</summary>
            <Form action={operate} label="Delete package">
              {fields("package.delete", pkg.id)}
              <label className="check">
                <input name="confirmed" type="checkbox" required />
                Permanently delete this package. The individual services are not
                affected.
              </label>
            </Form>
          </details>
        )}
      {section === "jobs" && creating && (
        <Panel title="Start a job">
          <Form
            action={operate}
            disabled={!editable}
            className="grid-form"
            label="Create job"
          >
            {fields("job.save")}
            {customerSelect()}
            {branchSelect()}
            <label className="field">
              Service
              <select aria-label="Service" name="serviceId" required>
                <option value="">Choose service</option>
                {data.services
                  .filter((s) => s.active)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {serviceLabel(s)}
                    </option>
                  ))}
              </select>
            </label>
            {assigneeSelect()}
            <label className="field">
              Applicant
              <select aria-label="Applicant" name="applicantId">
                <option value="">Customer / not specified</option>
                {data.customers
                  .filter((c) => c.kind === "individual")
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <Field label="Job title (optional)" name="title" required={false} />
            <Field label="Due date" name="dueAt" type="date" required={false} />
            <label className="field full">
              Notes
              <textarea name="notes" maxLength={3000} />
            </label>
          </Form>
        </Panel>
      )}
      {job && (
        <>
          <Panel
            title={job.title}
            description={`${name(job.customerId)} · ${branchName(job.branchId)}`}
          >
            <Badge>{job.status.replaceAll("_", " ")}</Badge>
            {data.jobApplicant && (
              <p>
                Applicant: <strong>{data.jobApplicant.name}</strong> ·{" "}
                {data.jobApplicant.relationship} · {data.jobApplicant.phone}
              </p>
            )}
            {job.parentJobId && (
              <p>
                <Link href={`${base}?id=${job.parentJobId}`}>
                  View combined invoice job →
                </Link>
              </p>
            )}
            {job.billId && can(ctx.role, "invoices.view") && (
              <p>
                <Link href={`/t/${tenantId}/invoices?id=${job.billId}`}>
                  Linked invoice →
                </Link>
              </p>
            )}
            <Form
              key={job.updatedAt.toISOString()}
              action={operate}
              disabled={
                !editable ||
                !can(ctx.role, "jobs.manage") ||
                (job.assigneeId !== ctx.userId && !can(ctx.role, "jobs.assign"))
              }
              className="grid-form"
            >
              {fields("job.update", job.id)}
              <JobStatusFields
                key={job.updatedAt.toISOString()}
                status={job.status}
                title={job.title}
                workflow={(job.workflow ?? []) as string[]}
                canNotify={can(ctx.role, "notifications.send")}
              />
              {assigneeSelect(job.assigneeId)}
              <Field
                label="Submission date"
                name="submittedAt"
                type="date"
                required={false}
                value={job.submittedAt ? dateInput(job.submittedAt) : ""}
              />
              <Field
                label="Application expiry"
                name="expiresAt"
                type="date"
                required={false}
                value={job.expiresAt ? dateInput(job.expiresAt) : ""}
              />
              <Field
                label="Application reference"
                name="reference"
                value={job.reference}
                required={false}
              />
              <Field
                label="Due date"
                name="dueAt"
                type="date"
                value={job.dueAt ? dateInput(job.dueAt) : ""}
                required={false}
              />
              <div className="full">
                <h3>Document checklist</h3>
                {(job.checklist as { name: string; done: boolean }[]).map(
                  (c) => (
                    <label className="check" key={c.name}>
                      <input
                        type="checkbox"
                        name="checklist"
                        value={c.name}
                        defaultChecked={c.done}
                      />
                      {c.name}
                    </label>
                  ),
                )}
              </div>
              <label className="field full">
                Notes
                <textarea
                  name="notes"
                  maxLength={3000}
                  defaultValue={job.notes}
                />
              </label>
              <label className="field full">
                Applicant information collected
                <textarea
                  name="applicantInfo"
                  defaultValue={job.applicantInfo}
                  maxLength={5000}
                />
              </label>
            </Form>
          </Panel>
          <Panel title="Included services & documents">
            {(job.items as JobItem[]).map((item) => (
              <div className="job-service" key={item.key}>
                <h3>{item.name}</h3>
                <small>Quantity: {item.quantity ?? "1"}</small>
                {item.documents.length ? (
                  item.documents.map((doc, i) => {
                    const files = data.assets.filter(
                      (a) => a.serviceKey === item.key && a.requirement === doc,
                    );
                    const received =
                      files.length > 0 ||
                      (job.checklist as { name: string; done: boolean }[]).some(
                        (c) =>
                          (c.name === `${item.key}: ${doc}` ||
                            (!job.billId && c.name === doc)) &&
                          c.done,
                      );
                    return (
                      <p key={i}>
                        <Badge tone={received ? "green" : "amber"}>
                          {received ? "Received" : "Pending"}
                        </Badge>{" "}
                        {doc}{" "}
                        {files.map((a) => (
                          <a key={a.id} href={`/t/${tenantId}/files/${a.id}`}>
                            {a.name} ↓{" "}
                          </a>
                        ))}
                      </p>
                    );
                  })
                ) : (
                  <p className="muted">No required documents configured.</p>
                )}
              </div>
            ))}
            {data.legacyJobs.map((j) => (
              <p key={j.id}>
                <Link href={`${base}?id=${j.id}`}>{j.title}</Link> · Historical
                service record · {j.status}
              </p>
            ))}
          </Panel>
          <Panel title="Customer notifications">
            {data.jobNotifications.length ? (
              data.jobNotifications.map((n) => (
                <div className="job-service" key={n.id}>
                  <strong>{n.subject}</strong>
                  <p>{n.body}</p>
                  <small>
                    {n.channel} · {n.status} ·{" "}
                    {n.createdAt.toLocaleString("en-GB", {
                      timeZone: "Asia/Dubai",
                    })}{" "}
                    ·{" "}
                    {data.jobActors.find((m) => m.id === n.actorId)?.name ??
                      "Employee"}
                  </small>
                  {n.error && <p role="status">{n.error}</p>}
                </div>
              ))
            ) : (
              <p className="muted">No notifications yet.</p>
            )}
          </Panel>
          {can(ctx.role, "costs.view") && (
            <Panel title="Approved job costs">
              <p>
                {money(
                  Number(
                    data.jobCosts
                      .reduce((s, e) => s.plus(e.total), decimal(0))
                      .minus(data.jobCostCredits?._sum.total ?? 0),
                  ),
                )}
              </p>
              {data.jobCosts.map((e) => (
                <p key={e.id}>
                  {e.number} · {money(Number(e.total))}
                </p>
              ))}
            </Panel>
          )}
          {can(ctx.role, "documents.view") &&
            assetsPanel(job.customerId, job.id)}
          <Panel title="Job history">
            <div className="timeline">
              {data.events.map((e) => (
                <div key={e.id}>
                  <Badge tone="neutral">{e.status.replaceAll("_", " ")}</Badge>
                  <p>{e.note}</p>
                  <small>
                    {e.createdAt.toLocaleString("en-GB", {
                      timeZone: "Asia/Dubai",
                    })}{" "}
                    ·{" "}
                    {data.jobActors.find((m) => m.id === e.actorId)?.name ??
                      "Team member"}
                  </small>
                </div>
              ))}
            </div>
          </Panel>
        </>
      )}
      {["quotations", "invoices"].includes(section) &&
        creating &&
        needsEntryBranch && (
          <Panel title="Choose a branch">
            <p>
              Select a specific branch in the header to create this document.
            </p>
          </Panel>
        )}
      {["quotations", "invoices"].includes(section) &&
        !needsEntryBranch &&
        (creating || (bill?.status === "draft" && query.edit === "1")) && (
          <Panel
            title={bill ? "Edit draft" : "Document details"}
            description="Drafts can be edited. Issuing creates a permanent numbered snapshot."
          >
            <Form
              action={operate}
              disabled={
                !editable ||
                !can(
                  ctx.role,
                  section === "quotations" ? "quotes.create" : "invoices.draft",
                )
              }
              className="grid-form"
              label="Save draft"
            >
              {fields(
                section === "quotations" ? "quote.save" : "invoice.save",
                bill?.id,
              )}
              <DocumentCustomer
                tenantId={tenantId}
                customers={data.customers.map((c) => ({
                  id: c.id,
                  name: c.name,
                  kind: c.kind,
                }))}
                canManage={can(ctx.role, "customers.edit")}
                canViewIdentity={can(ctx.role, "documents.view")}
                customerId={bill?.customerId}
                applicantId={bill?.applicantRecordId}
              />
              {ctx.role.owner ? (
                branchSelect(bill?.branchId)
              ) : (
                <div className="field">
                  <span>Branch</span>
                  <strong>
                    {data.branches.find((b) => b.id === entryBranch)?.name}
                  </strong>
                  <Hidden name="branchId" value={entryBranch} />
                </div>
              )}
              <WorkingDate
                tenantId={tenantId}
                sessionKey={currentSession!.createdAt.toISOString()}
                initial={
                  bill
                    ? dateInput(bill.supplyAt)
                    : query.supplyAt &&
                        /^\d{4}-\d{2}-\d{2}$/.test(query.supplyAt)
                      ? query.supplyAt
                      : undefined
                }
              />
              <Field
                label={section === "quotations" ? "Valid until" : "Payment due"}
                name="dueAt"
                type="date"
                value={dateInput(
                  bill?.dueAt ??
                    new Date(
                      Date.now() +
                        (section === "quotations"
                          ? workflowSettings(t.workflowSettings).quoteDays
                          : workflowSettings(t.workflowSettings).invoiceDays) *
                          86400000,
                    ),
                )}
              />
              <LineEditor
                tenantId={tenantId}
                branchId={entryBranch}
                vatEnabled={t.vatEnabled}
                canManageVat={can(ctx.role, "settings.manage")}
                branchPrices={data.branchPrices.map((p) => ({
                  ...p,
                  amount: p.amount.toFixed(2),
                }))}
                key={`${bill?.id ?? "new"}:${t.vatRevision}:${entryBranch}`}
                services={services}
                initial={
                  bill
                    ? (bill.lines as BillLine[])
                    : query.serviceId &&
                        services.some((s) => s.id === query.serviceId)
                      ? calculateLines(
                          catalogLines(
                            services.find((s) => s.id === query.serviceId)!,
                          ).map((line) => ({
                            ...line,
                            unitPrice:
                              line.category === "service"
                                ? (data.branchPrices
                                    .find(
                                      (p) =>
                                        p.branchId ===
                                          (query.branch ??
                                            data.branches[0]?.id) &&
                                        p.serviceId === line.serviceId &&
                                        p.component === line.component,
                                    )
                                    ?.amount.toFixed(2) ?? line.unitPrice)
                                : line.unitPrice,
                          })),
                        ).lines
                      : undefined
                }
                serviceDiscountOnly={
                  !bill || bill.pricePolicy === "service_only"
                }
                overallDiscount={bill?.overallDiscount.toFixed(2) ?? "0"}
                canDiscount={can(ctx.role, "discounts.apply")}
                canOverride={can(ctx.role, "pricing.override")}
              />
              <label className="field full">
                Terms
                <textarea
                  name="terms"
                  defaultValue={bill?.terms ?? t.footer}
                  maxLength={3000}
                />
              </label>
            </Form>
            {bill &&
              can(
                ctx.role,
                section === "quotations" ? "quotes.create" : "invoices.issue",
              ) && (
                <Form
                  action={operate}
                  disabled={!editable}
                  label={
                    section === "quotations"
                      ? "Issue quotation"
                      : "Issue invoice"
                  }
                >
                  {fields(
                    section === "quotations" ? "quote.issue" : "invoice.issue",
                    bill.id,
                  )}
                  {bill.kind === "invoice" && (
                    <InvoicePaymentFields
                      accounts={data.accounts.filter(
                        (a) => a.branchId === bill.branchId,
                      )}
                      canCollect={can(ctx.role, "payments.collect")}
                    />
                  )}
                </Form>
              )}
          </Panel>
        )}
      {bill?.status === "draft" &&
        (bill.vatEnabled !== t.vatEnabled ||
          bill.vatRevision !== t.vatRevision) && (
          <p className="notice">
            Company VAT settings have changed. Review and save this draft before
            issuing it.
          </p>
        )}
      {bill && !(bill.status === "draft" && query.edit === "1") && (
        <>
          <Panel
            title={
              bill.number ??
              (bill.kind === "quote" ? "Draft quotation" : "Draft invoice")
            }
            description={`${bill.kind === "credit" ? "Credit note" : bill.kind === "quote" ? "Quotation" : "Invoice"} · ${bill.status} · Version ${bill.version}`}
          >
            {bill.kind !== "credit" &&
              can(
                ctx.role,
                bill.kind === "quote" ? "quotes.create" : "invoices.draft",
              ) && (
                <Form action={operate} label="Clone to new draft">
                  {fields("document.clone", bill.id)}
                </Form>
              )}
            {bill.kind === "invoice" &&
              bill.status === "issued" &&
              can(ctx.role, "invoices.cancel") && (
                <details>
                  <summary>Cancel invoice</summary>
                  <Form action={operate} label="Cancel invoice">
                    {fields("invoice.cancel", bill.id)}
                    <Field label="Cancellation reason" name="reason" />
                    <label className="field">
                      Existing payments
                      <select name="settlement">
                        <option value="credit">
                          Retain as customer credit
                        </option>
                        <option value="refund">Request refund approval</option>
                      </select>
                    </label>
                    <p className="muted">
                      Fully paid invoices cannot be cancelled here. The original
                      invoice and jobs remain in the history.
                    </p>
                  </Form>
                </details>
              )}
            {bill.kind === "quote" &&
              ["issued", "expired", "accepted"].includes(bill.status) &&
              can(ctx.role, "quotes.create") && (
                <details>
                  <summary>Extend quotation validity</summary>
                  <Form
                    action={operate}
                    className="grid-form"
                    label="Extend quotation"
                  >
                    {fields("quote.extend", bill.id)}
                    <Field label="New valid until" name="dueAt" type="date" />
                    <Field label="Extension reason" name="reason" />
                  </Form>
                </details>
              )}
            {bill.kind === "invoice" &&
              bill.status === "issued" &&
              can(ctx.role, "jobs.view") &&
              (data.invoiceJob &&
              !can(ctx.role, "jobs.assign") &&
              data.invoiceJob.assigneeId !== ctx.userId ? (
                <p className="muted">
                  Job created and assigned to another employee.
                </p>
              ) : data.invoiceJob ? (
                <p>
                  <Link
                    className="secondary"
                    href={`/t/${tenantId}/jobs?id=${data.invoiceJob.id}`}
                  >
                    View Job
                  </Link>
                </p>
              ) : can(ctx.role, "jobs.manage") && editable ? (
                <Form action={createInvoiceJobAction} label="Create Job">
                  {fields("invoice.job", bill.id)}
                  {assigneeSelect()}
                  <small>
                    All invoice services are included. Payment is not required
                    to start the job.
                  </small>
                </Form>
              ) : null)}
            <div className="document-meta">
              <div>
                <small>Customer</small>
                <strong>
                  {(bill.snapshot as { customer?: { name: string } })?.customer
                    ?.name ?? name(bill.customerId)}
                </strong>
              </div>
              <div>
                <small>Issued</small>
                <strong>{bill.issuedAt ? dates(bill.issuedAt) : "—"}</strong>
              </div>
              <div>
                <small>Branch</small>
                <strong>{branchName(bill.branchId)}</strong>
              </div>
              <a
                className="secondary"
                target="_blank"
                rel="noopener noreferrer"
                href={`${pdf("bill", bill.id)}?preview=1`}
              >
                Open PDF
              </a>
              {bill.status === "draft" &&
                editable &&
                can(
                  ctx.role,
                  bill.kind === "quote" ? "quotes.create" : "invoices.draft",
                ) && (
                  <Link
                    className="secondary"
                    href={`${base}?id=${bill.id}&edit=1`}
                  >
                    Edit draft
                  </Link>
                )}
              <a className="secondary" href={pdf("bill", bill.id)}>
                Download PDF ↓
              </a>
            </div>
            {bill.status === "draft" &&
              editable &&
              can(
                ctx.role,
                bill.kind === "quote" ? "quotes.create" : "invoices.issue",
              ) && (
                <Form
                  action={operate}
                  label={
                    bill.kind === "quote" ? "Issue quotation" : "Issue invoice"
                  }
                >
                  {fields(
                    bill.kind === "quote" ? "quote.issue" : "invoice.issue",
                    bill.id,
                  )}
                  {bill.kind === "invoice" && (
                    <InvoicePaymentFields
                      accounts={data.accounts.filter(
                        (a) => a.branchId === bill.branchId,
                      )}
                      canCollect={can(ctx.role, "payments.collect")}
                    />
                  )}
                </Form>
              )}
            {bill.kind === "invoice" && bill.status === "issued" && (
              <p>
                <Badge
                  tone={due(bill.id, bill.total).eq(0) ? "green" : "neutral"}
                >
                  {due(bill.id, bill.total).eq(0)
                    ? "Paid"
                    : due(bill.id, bill.total).lt(bill.total)
                      ? "Partially paid"
                      : "Unpaid"}
                </Badge>
              </p>
            )}
            <PdfPreview
              src={`${pdf("bill", bill.id)}?preview=1&v=${bill.updatedAt.getTime()}`}
              title={`${bill.kind === "quote" ? "Quotation" : "Invoice"} PDF preview`}
            />
            <div className="bill-totals">
              <span>
                Overall discount{" "}
                <strong>{money(Number(bill.overallDiscount))}</strong>
              </span>
              <span>
                Net excluding VAT{" "}
                <strong>{money(Number(bill.total.minus(bill.tax)))}</strong>
              </span>
              <span>
                VAT <strong>{money(Number(bill.tax))}</strong>
              </span>
              <span>
                Total <strong>{money(Number(bill.total))}</strong>
              </span>
              {bill.kind === "invoice" && (
                <span>
                  Outstanding{" "}
                  <strong>{money(Number(due(bill.id, bill.total)))}</strong>
                </span>
              )}
            </div>
            {bill.reason && <p>Reason: {bill.reason}</p>}
            {bill.parentId && (
              <Link href={`${base}?id=${bill.parentId}`}>
                Original document →
              </Link>
            )}
            {bill.terms && <p className="document-terms">{bill.terms}</p>}
          </Panel>
          {bill.kind === "quote" &&
            bill.status !== "draft" &&
            can(ctx.role, "quotes.create") &&
            editable && (
              <Panel title="Quotation actions">
                <div className="action-grid">
                  {bill.status === "issued" && (
                    <Form action={operate} label="Update status">
                      {fields("quote.status", bill.id)}
                      <label className="field">
                        Status
                        <select aria-label="Quotation status" name="status">
                          <option value="accepted">Accepted</option>
                          <option value="rejected">Rejected</option>
                          <option value="cancelled">Cancelled</option>
                          <option value="expired">Expired</option>
                        </select>
                      </label>
                    </Form>
                  )}
                  {!["draft", "superseded"].includes(bill.status) && (
                    <Form action={operate} label="Create revised draft">
                      {fields("quote.revise", bill.id)}
                    </Form>
                  )}
                  {bill.status === "accepted" &&
                    can(ctx.role, "invoices.draft") && (
                      <Form action={operate} label="Convert to invoice">
                        {fields("quote.convert", bill.id)}
                        {can(ctx.role, "jobs.manage") && (
                          <>
                            <p className="muted">
                              Create one job for all services from the issued
                              invoice.
                            </p>
                          </>
                        )}
                      </Form>
                    )}
                </div>
              </Panel>
            )}
          {bill.kind === "invoice" &&
            can(ctx.role, "refunds.request") &&
            editable && (
              <details className="panel">
                <summary>Issue a credit note</summary>
                <p>
                  Enter the quantities to credit. Previous credits are included
                  in the validation. Excess paid funds become available
                  advances.
                </p>
                <Form action={operate} label="Request credit note">
                  {fields("invoice.credit", bill.id)}
                  <CreditQuantities lines={bill.lines as BillLine[]} />
                  <Field label="Reason for credit" name="reason" />
                </Form>
              </details>
            )}
          {data.credits.filter((c) => c.parentId === bill.id).length > 0 && (
            <Panel title="Credit notes">
              {data.credits
                .filter((c) => c.parentId === bill.id)
                .map((c) => (
                  <p key={c.id}>
                    <Link href={`${base}?id=${c.id}`}>
                      {c.number} · {money(Number(c.total))}
                    </Link>
                  </p>
                ))}
            </Panel>
          )}
          {data.versions.length > 0 && (
            <Panel title="Related versions & invoice">
              {data.versions.map((v) => (
                <p key={v.id}>
                  <Link
                    href={`/t/${tenantId}/${v.kind === "quote" ? "quotations" : "invoices"}?id=${v.id}`}
                  >
                    {v.number ?? "Draft"} · {v.kind} · version {v.version} ·{" "}
                    {v.status}
                  </Link>
                </p>
              ))}
            </Panel>
          )}
        </>
      )}
      {section === "invoices" &&
        !selected &&
        !creating &&
        can(ctx.role, "settings.manage") && (
          <details className="panel">
            <summary>Document numbering settings</summary>
            <p>
              Configure a branch’s prefix and starting number before its first
              document is issued. Numbering is locked afterwards.
            </p>
            {data.sequences.map((s) => (
              <p className="muted" key={s.id}>
                {branchName(s.branchId)} · {s.kind}: {s.prefix} · next{" "}
                {s.nextValue} {s.used ? "(locked)" : ""}
              </p>
            ))}
            <Form
              action={operate}
              className="grid-form"
              disabled={!editable}
              label="Save numbering"
            >
              {fields("sequence.save")}
              {branchSelect()}
              <label className="field">
                Document type
                <select aria-label="Document type" name="kind">
                  {[
                    "quote",
                    "invoice",
                    "credit",
                    "receipt",
                    "refund",
                    "reversal",
                  ].map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>
              <Field label="Prefix" name="prefix" value="MAIN-INV" />
              <Field
                label="Starting number"
                name="nextValue"
                type="number"
                min={1}
                value="1"
              />
            </Form>
          </details>
        )}
      {section === "payments" && creating && (
        <Panel
          title="Record a receipt"
          description="A unique reference prevents accidental duplicate entries. An unallocated payment is a customer advance."
        >
          <Form
            action={operate}
            disabled={!editable}
            className="grid-form"
            label="Record receipt"
          >
            {fields("receipt.create")}
            <Field
              label="Amount received (AED)"
              name="amount"
              type="number"
              min={0.01}
            />
            <label className="field">
              Payment method
              <select aria-label="Payment method" name="method">
                <option value="cash">Cash</option>
                <option value="bank">Bank transfer</option>
                <option value="card">Card</option>
              </select>
            </label>
            <Field label="Payment reference" name="reference" />
            <Field
              label="Payment date"
              name="paidAt"
              type="date"
              value={dateInput(new Date())}
            />
            <PaymentEntry
              tenantId={tenantId}
              customers={data.customers.map((c) => ({
                id: c.id,
                name: c.name,
              }))}
              branches={data.branches.map((b) => ({ id: b.id, name: b.name }))}
              initialBranch={query.branch}
            />
          </Form>
        </Panel>
      )}
      {receipt && can(ctx.role, "credit.transfer") && (
        <Panel
          title="Use credit at another branch"
          description="Transfer and allocate credit to an invoice for the same customer. This creates no cash movement."
        >
          <Form action={operate} className="grid-form" label="Transfer credit">
            {fields("credit.transfer")}
            <Hidden name="receiptId" value={receipt.id} />
            <label className="field">
              Destination invoice
              <select name="invoiceId" required>
                <option value="">Choose invoice</option>
                {data.transferInvoices.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.number} · {branchName(i.branchId)}
                  </option>
                ))}
              </select>
            </label>
            <Field label="Amount (AED)" name="amount" />
            <Field label="Reason" name="reason" />
          </Form>
        </Panel>
      )}
      {receipt && (
        <>
          <Panel
            title={receipt.number}
            description={`${name(receipt.customerId)} · ${branchName(receipt.branchId)} · ${receipt.method}`}
          >
            <Stats
              items={[
                {
                  label: "Received",
                  value: money(Number(receipt.amount)),
                  note: dates(receipt.paidAt),
                },
                {
                  label: "Allocated",
                  value: money(
                    Number(
                      data.allocations
                        .filter((a) => a.receiptId === receipt.id)
                        .reduce((n, a) => n.plus(a.amount), decimal(0)),
                    ),
                  ),
                  note: "Net invoice allocations",
                },
                {
                  label: "Refunded / reversed",
                  value: money(
                    Number(
                      data.adjustments
                        .filter((a) => a.receiptId === receipt.id)
                        .reduce((n, a) => n.plus(a.amount), decimal(0)),
                    ),
                  ),
                  note: "Recorded adjustments",
                },
                {
                  label: "Available advance",
                  value: money(Number(available(receipt))),
                  note: receipt.reference,
                },
              ]}
            />
            <a className="secondary" href={pdf("receipt", receipt.id)}>
              Download receipt ↓
            </a>
          </Panel>
          {can(ctx.role, "payments.collect") && available(receipt).gt(0) && (
            <Panel title="Allocate available advance">
              <Form
                action={operate}
                disabled={!editable}
                label="Allocate payment"
              >
                {fields("receipt.allocate", receipt.id)}
                <PaymentEntry
                  key={`${receipt.id}:${available(receipt).toFixed(2)}`}
                  tenantId={tenantId}
                  customers={[]}
                  branches={[]}
                  initialCustomer={receipt.customerId}
                  initialBranch={receipt.branchId}
                  fixed
                />
              </Form>
            </Panel>
          )}
          <Panel title="Allocation history">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Invoice</th>
                    <th>Amount</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {data.allocations
                    .filter((a) => a.receiptId === receipt.id)
                    .map((a) => (
                      <tr key={a.id}>
                        <td>{dates(a.createdAt)}</td>
                        <td>
                          <Link
                            href={`/t/${tenantId}/invoices?id=${a.invoiceId}`}
                          >
                            {data.invoices.find((i) => i.id === a.invoiceId)
                              ?.number ?? "Invoice"}
                          </Link>
                        </td>
                        <td>{money(Number(a.amount))}</td>
                        <td>{a.reason}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Panel>
          {data.adjustments
            .filter((a) => a.receiptId === receipt.id)
            .map((a) => (
              <Panel
                key={a.id}
                title={a.number}
                description={`${a.kind} · ${money(Number(a.amount))} · ${dates(a.createdAt)}`}
              >
                <p>{a.reason}</p>
                <a href={pdf("adjustment", a.id)}>Download document ↓</a>
              </Panel>
            ))}
          {editable &&
            (can(ctx.role, "refunds.request") ||
              can(ctx.role, "payments.reverse")) && (
              <details className="panel">
                <summary>Refund or reverse this payment</summary>
                <p>
                  A refund can only use an available advance. A reversal
                  corrects an erroneous receipt and reopens its invoices. Each
                  action requires a reason.
                </p>
                <div className="two-col">
                  {can(ctx.role, "refunds.request") &&
                    available(receipt).gt(0) && (
                      <Form action={operate} label="Request refund">
                        {fields("receipt.refund", receipt.id)}
                        <Field
                          label="Refund amount (AED)"
                          name="amount"
                          type="number"
                          min={0.01}
                        />
                        <Field label="Refund reason" name="reason" />
                      </Form>
                    )}
                  {can(ctx.role, "payments.reverse") &&
                    !data.adjustments.some(
                      (a) => a.receiptId === receipt.id,
                    ) && (
                      <Form action={operate} label="Reverse receipt">
                        {fields("receipt.reverse", receipt.id)}
                        <Field label="Reversal reason" name="reason" />
                      </Form>
                    )}
                </div>
              </details>
            )}
        </>
      )}
    </Shell>
  );
}
