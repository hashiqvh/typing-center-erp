import { requireUser, tenantAccess } from "@/lib/auth";
import { scoped } from "@/lib/db";
import { BranchSwitcher } from "./branch-switcher";
import { Navigation } from "./navigation";
import Link from "next/link";
import { cookies } from "next/headers";
import { ThemeToggle } from "./theme-toggle";
import {
  MapPin,
  FolderTree,
  Building2,
  ContactRound,
  BriefcaseBusiness,
  ClipboardList,
  FileText,
  ReceiptText,
  Banknote,
  LayoutDashboard,
  Users,
  ShieldCheck,
  Palette,
  CreditCard,
  ScrollText,
  LogOut,
  ArrowUpRight,
  Layers3,
  GitBranch,
} from "lucide-react";
import { Fragment, type ReactNode, type CSSProperties } from "react";
import { logout } from "@/app/auth-actions";
export function Field({
  label,
  name,
  value = "",
  type = "text",
  required = true,
  min,
  max,
}: {
  label: string;
  name: string;
  value?: string | number;
  type?: string;
  required?: boolean;
  min?: number;
  max?: number;
}) {
  return (
    <label className="field">
      {label}
      <input
        name={name}
        type={type}
        step={type === "number" ? "any" : undefined}
        defaultValue={value}
        required={required}
        min={min}
        max={max}
        maxLength={type === "password" ? 128 : 1000}
      />
    </label>
  );
}
export function Hidden({ name, value }: { name: string; value: string }) {
  return <input type="hidden" name={name} value={value} />;
}
export function Panel({
  title,
  description,
  children,
  className = "",
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      {(title || description) && (
        <div className="panel-head">
          {title && <h2>{title}</h2>}
          {description && <p>{description}</p>}
        </div>
      )}
      {children}
    </section>
  );
}
export function Badge({
  children,
  tone = "green",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function Stats({
  items,
}: {
  items: { label: string; value: string | number; note: string }[];
}) {
  return (
    <div className="stats">
      {items.map((i) => (
        <div className="stat" key={i.label}>
          <span>{i.label}</span>
          <strong>{i.value}</strong>
          <small>{i.note}</small>
        </div>
      ))}
    </div>
  );
}
export const dates = (d: Date) =>
  new Intl.DateTimeFormat("en-AE", {
    dateStyle: "medium",
    timeZone: "Asia/Dubai",
  }).format(d);
export const dateInput = (d: Date) => d.toISOString().slice(0, 10);
export const money = (n: number) =>
  new Intl.NumberFormat("en-AE", {
    style: "currency",
    currency: "AED",
    maximumFractionDigits: 2,
  }).format(n);
const icons = {
  "petty-cash": Banknote,
  reports: ReceiptText,
  notifications: FileText,
  "service-pricing": Banknote,
  "application-workflows": ClipboardList,
  "bank-details": Banknote,
  profile: ContactRound,
  suppliers: Building2,
  expenses: ReceiptText,
  accounts: Banknote,
  approvals: ShieldCheck,
  closing: ClipboardList,
  employees: Users,
  customers: ContactRound,
  services: BriefcaseBusiness,
  "service-categories": FolderTree,
  "service-locations": MapPin,
  jobs: ClipboardList,
  quotations: FileText,
  invoices: ReceiptText,
  payments: Banknote,
  overview: LayoutDashboard,
  branches: GitBranch,
  team: Users,
  roles: ShieldCheck,
  branding: Palette,
  subscription: CreditCard,
  audit: ScrollText,
  tenants: Building2,
  plans: Layers3,
};
export async function Shell({
  children,
  name,
  user,
  section,
  links,
  platform = false,
  platformMfa = true,
  color = "#34363a",
  appearance = "system",
  logo,
}: {
  children: ReactNode;
  name: string;
  user: string;
  section: string;
  links: { key: string; label: string; href: string }[];
  platform?: boolean;
  platformMfa?: boolean;
  color?: string;
  appearance?: string;
  logo?: string;
}) {
  {
    const preference = (await cookies()).get(
      platform ? "platform-theme" : "workspace-theme",
    )?.value;
    if (preference === "light" || preference === "dark")
      appearance = preference;
  }
  const tenantId = links
    .map((l) => l.href.match(/^\/t\/([^/]+)\//)?.[1])
    .find(Boolean);
  const account = tenantId ? await requireUser() : null;
  const branchData = tenantId
    ? await tenantAccess(tenantId, "dashboard.view", false, async (tx, ctx) =>
        tx.branch.findMany({
          where: {
            tenantId,
            active: true,
            ...(!ctx.role.owner ? { id: { in: ctx.member.branchIds } } : {}),
          },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        }),
      )
    : [];
  const membershipCount = account
    ? await scoped(account.id, "", false, (tx) =>
        tx.membership.count({ where: { userId: account.id, active: true } }),
      )
    : 0;
  const selectedBranch = tenantId
    ? ((await cookies()).get(`branch-${tenantId}`)?.value ?? "")
    : "";
  return (
    <div
      className="shell"
      data-section={section}
      data-theme={appearance}
      style={{ "--brand": color } as CSSProperties}
    >
      <aside className="sidebar">
        <Link
          className="wordmark"
          href={
            platform
              ? "/platform"
              : tenantId
                ? `/t/${tenantId}/overview`
                : "/workspaces"
          }
        >
          <span className="mark">
            <Layers3 size={23} />
          </span>
          <span>
            counter<span className="wordmark-dot">.</span>
            <small>TYPING CENTER ERP</small>
          </span>
        </Link>
        <Navigation>
          {links.map((l, index) => {
            const group = (key: string) =>
              [
                "overview",
                "customers",
                "services",
                "jobs",
                "quotations",
                "invoices",
                "payments",
                "notifications",
              ].includes(key)
                ? "MAIN MENU"
                : [
                      "suppliers",
                      "expenses",
                      "accounts",
                      "approvals",
                      "closing",
                      "reports",
                      "petty-cash",
                    ].includes(key)
                  ? "FINANCE"
                  : "MANAGEMENT";
            const Icon = icons[l.key as keyof typeof icons] ?? LayoutDashboard;
            return (
              <Fragment key={l.key}>
                {(index === 0 ||
                  (!platform &&
                    group(links[index - 1].key) !== group(l.key))) && (
                  <div className="nav-group-label">
                    {platform ? "PLATFORM" : group(l.key)}
                  </div>
                )}
                <Link
                  href={l.href}
                  aria-current={section === l.key ? "page" : undefined}
                  className={section === l.key ? "active" : ""}
                >
                  <Icon size={18} aria-hidden />
                  {l.label}
                </Link>
              </Fragment>
            );
          })}
        </Navigation>
        <div className="sidebar-bottom">
          <div className="secure-note">
            <ShieldCheck size={17} />{" "}
            {platform
              ? platformMfa
                ? "Protected by two-step verification"
                : "Platform administrator"
              : "Your business."}
          </div>
          {tenantId && branchData.length > 1 && (
            <BranchSwitcher
              tenantId={tenantId}
              branches={branchData}
              value={
                branchData.some((b) => b.id === selectedBranch)
                  ? selectedBranch
                  : ""
              }
            />
          )}
          {tenantId && branchData.length === 1 && (
            <small className="muted">{branchData[0].name}</small>
          )}
          {membershipCount > 1 && (
            <Link className="switch" href="/workspaces">
              Switch business <ArrowUpRight size={15} />
            </Link>
          )}
          <form action={logout}>
            <button className="logout">
              <LogOut size={17} /> Sign out
            </button>
          </form>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <span className="workspace-title">
            {platform ? "Platform" : name} <span className="slash">/</span>{" "}
            {links.find((l) => l.key === section)?.label ?? "Overview"}
          </span>
          <div className="topbar-actions">
            <ThemeToggle
              appearance={appearance}
              cookieName={platform ? "platform-theme" : "workspace-theme"}
            />
            <Link
              href={tenantId ? `/profile?tenantId=${tenantId}` : "/profile"}
              className="profile"
              aria-label="My profile"
            >
              <span className="avatar">{user.slice(0, 1).toUpperCase()}</span>
              {user}
            </Link>
          </div>
        </header>
        <main id="main-content" className="content">
          {children}
        </main>
        <footer className="footer">
          Counter ERP{" "}
          <span>Built for the business behind every application.</span>
        </footer>
      </div>
    </div>
  );
}
export function Heading({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  );
}
