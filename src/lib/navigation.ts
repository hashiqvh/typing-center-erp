import { can, type Permission } from "./permissions";
export const sections: {
  key: string;
  label: string;
  permission: Permission;
  alternatives?: Permission[];
}[] = [
  { key: "overview", label: "Overview", permission: "dashboard.view" },
  { key: "customers", label: "Customers", permission: "customers.view" },
  { key: "services", label: "Services / Packages", permission: "services.view" },
  { key: "jobs", label: "Jobs", permission: "jobs.view" },
  { key: "quotations", label: "Quotations", permission: "quotes.view" },
  {
    key: "invoices",
    label: "Invoices",
    permission: "invoices.view",
    alternatives: ["invoices.draft"],
  },
  { key: "payments", label: "Payments", permission: "payments.view" },
  {
    key: "notifications",
    label: "Notifications",
    permission: "notifications.send",
  },
  {
    key: "suppliers",
    label: "Suppliers",
    permission: "finance.view",
    alternatives: ["finance.manage"],
  },
  {
    key: "expenses",
    label: "Expenses",
    permission: "finance.view",
    alternatives: ["finance.manage"],
  },
  {
    key: "accounts",
    label: "Accounts & income",
    permission: "finance.view",
    alternatives: ["finance.manage"],
  },
  {
    key: "petty-cash",
    label: "Central petty cash",
    permission: "pettycash.manage",
  },
  { key: "reports", label: "Reports", permission: "finance.view" },
  { key: "approvals", label: "Approvals", permission: "approvals.view" },
  {
    key: "closing",
    label: "Daily closing",
    permission: "closing.manage",
    alternatives: ["closing.approve", "finance.view"],
  },
  {
    key: "service-categories",
    label: "Service categories",
    permission: "services.manage",
  },
  {
    key: "service-locations",
    label: "Service locations",
    permission: "services.manage",
  },
  {
    key: "service-pricing",
    label: "Branch pricing",
    permission: "services.manage",
  },
  {
    key: "application-workflows",
    label: "Application workflows",
    permission: "settings.manage",
  },
  { key: "branches", label: "Branches", permission: "branches.view" },
  { key: "employees", label: "Employees", permission: "employees.manage" },
  { key: "roles", label: "Roles & permissions", permission: "roles.manage" },
  { key: "bank-details", label: "Bank details", permission: "settings.manage" },
  { key: "branding", label: "Brand & settings", permission: "settings.manage" },
  {
    key: "subscription",
    label: "Subscription",
    permission: "subscription.view",
  },
  { key: "audit", label: "Audit log", permission: "audit.view" },
];
export const operationalSections = [
  "customers",
  "services",
  "jobs",
  "quotations",
  "invoices",
  "payments",
];
export function sectionPermission(
  role: { owner: boolean; permissions: string[] },
  key: string,
) {
  const s = sections.find((s) => s.key === key)!;
  return (
    [s.permission, ...(s.alternatives ?? [])].find((p) => can(role, p)) ??
    s.permission
  );
}
export function workspaceLinks(
  tenantId: string,
  role: { owner: boolean; permissions: string[] },
) {
  return sections
    .filter((s) => can(role, sectionPermission(role, s.key)))
    .map((s) => ({
      key: s.key,
      label: s.label,
      href: `/t/${tenantId}/${s.key}`,
    }));
}

export const financeSections = [
  "suppliers",
  "expenses",
  "accounts",
  "approvals",
  "closing",
];

export const platformLinks = [
  ["overview", "Overview"],
  ["tenants", "Tenants"],
  ["plans", "Plans"],
  ["payments", "Payments"],
  ["audit", "Audit log"],
].map(([key, label]) => ({ key, label, href: `/platform?tab=${key}` }));
