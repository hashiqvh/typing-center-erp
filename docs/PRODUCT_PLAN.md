# Typing Center ERP — agreed product plan

## Decisions
Multi-tenant SaaS for UAE typing centers; each tenant supports multiple branches. Next.js + TypeScript, PostgreSQL + Prisma, private object storage, Docker/VPS deployment. AED, Asia/Dubai, English UI and bilingual English/Arabic financial PDFs. Operational finance rather than a general ledger. Owner-led tenant onboarding and manually recorded SaaS subscriptions. Preset and custom tenant roles. Workspace: typing-center-erp.

## Milestone 1 — SaaS foundation
- Authentication, separate platform login with optional initial TOTP setup (Skip for now), mandatory verification after enrollment, revocable sessions, password reset, invitations.
- Shared database with enforced tenant isolation and PostgreSQL row-level security. Tenant/branch membership checked server-side, including exports/files/jobs.
- Platform owner: create tenants/invite owners, plans and branch/user/storage quotas, trials, renewal dates, manual subscription payments, usage/revenue summaries, suspend/reactivate tenants, platform audit history. No impersonation or automatic access to operational customer data.
- Tenant switching for users with multiple memberships. Branch creation, settings and staff branch assignments.
- Preset owner, branch manager, accountant, cashier, typing staff and auditor roles; tenant-defined custom roles and action permissions. One role per membership, many permitted branches. Last-owner protection, ownership transfer, deactivate members and revoke sessions.
- Tenant business name (English/Arabic), address/contact/tax details, logo, theme presets/custom brand color, light/dark/system user preference, document footer and terms. Branch contact/footer overrides. One document layout; numbering configured before first issuance in milestone 2.
- Expired subscriptions read-only with owner export/renewal access; administrative suspension blocks workspace access. Plan limits independent of RBAC.
- Audit actors, tenant, branch, action and timestamps; exclude secrets/documents. Backups and operational health checks.

## Milestone 2 — Core operations

Implemented in the local project; see [workflow and implementation notes](MILESTONE_2.md).
Customers (individual/company), contacts and linked applicants, identification references, private documents/expiry reminders, statements; shared tenant directory with branch-scoped transactions and separate sensitive-document permission.
Service catalog: bilingual service names, categories, government fees/service charges/other charges, price/cost defaults, document checklists.
Jobs: customer/applicant/branch/service/assignee, application reference, due dates, checklists, notes/files; New → Awaiting documents → Ready → Submitted → In progress → Completed; Rejected/Cancelled alternatives. History, workload, manual government references; progress independent of billing.
Quotations: draft/issued/accepted/rejected/expired/cancelled; items, discounts, taxes, validity/terms, bilingual PDF/version history, idempotent conversion to draft invoice and optional jobs.
Invoices: branch sequences unique within tenant; snapshot customer/pricing/tax/branding at issuance; immutable issued records; partial payments, allocation, receipts, advances, credit notes, refunds and reversals. Cash/bank/card recording without gateway. Decimal arithmetic and atomic duplicate protection. Verify UAE invoice/tax requirements before production.

## Milestone 3 — Financial operations

Implemented locally; see [workflow and boundaries](MILESTONE_3.md). Client additions include structured customer documents, company employees, internal employee records, direct income and the supplied lighter dashboard style.
Suppliers, categories, expenses/bills, attachments, approvals, partial payments, statements, job costs, account selection and reversal/credit corrections.
Cash/bank/card clearing accounts, opening balances, audited transfers; cashier shifts, expected/count cash, discrepancy reasons, manager close approval; lock closed periods, audited authorized reopening; branch/consolidated summaries. Not double-entry accounting.
Approvals: expenses, credits/refunds, commissions, closings; draft/submitted/approved/rejected; no self-approval except audited owner override.

## Milestone 4 — Complete first release
Staff/referral commissions: fixed or percentage of discounted net service charge excluding government fees/tax; snapshot rules; payable after completed job and fully paid invoice; approve/pay; credits/refunds adjust subsequent payout.
In-app expiry/overdue/approval/subscription reminders. Email invitations/recovery/subscription reminders. External customer SMS/WhatsApp deferred.
Dashboards/reports: invoiced sales vs collections vs operational margin, receivables ageing, suppliers, cash/bank, closing discrepancies, service/job margin, workload, commissions, branch comparison and consolidation. Authorized CSV and printable exports; relevant date/branch/staff/customer/service filters.
Bilingual PDFs, security/regression tests, restore exercise and controlled pilot.

## Roles
- SaaS owner: platform tenants/plans/subscriptions/usage/audit only; no default operational data access.
- Tenant owner: all tenant branches/features, roles/users/branding/subscription/export/approvals and ownership transfer.
- Branch manager: assigned branch operations, jobs/reports/approvals; no role or subscription management.
- Accountant: assigned branch finance, suppliers, expenses/accounts/reconciliation/reports and commission preparation.
- Cashier: customer lookup, invoices, collections/receipt printing/own shift; no refunds or approvals.
- Typing staff: customer registration, quotation/invoice drafts, assigned jobs/documents; no collections/finance reports.
- Auditor: permitted branch read-only operations/finance; no sensitive documents or exports by default.
- Custom: selected module/action permissions plus branch scopes; cannot gain platform or protected owner powers.
Actions: view/create/edit drafts/issue/collect/approve/reverse/export/manage. Separate cost, commission-rule, sensitive-document and export permissions. Owners manage membership/roles by default; protect last owner; changed permissions effective next request.

## Acceptance and rollout
Test tenant/branch isolation across URLs/actions/search/files/exports/jobs; role changes and privilege escalation; duplicate/concurrent financial writes; immutable issued snapshots; quote conversion/payment reconciliation; approval separation; close locking; commission adjustments; subscriptions and quotas; Arabic and multi-page PDFs; backup restore. Monitor failures, failed jobs, storage and backups. Deliver all four milestones before broad launch.

## Deferred
Full accounting/general ledger, payroll, inventory, self-service paid signup, customer portal, Arabic UI, government integrations, tax filing/e-invoicing integrations, WhatsApp/SMS, mobile apps.

## Accepted revision — 27 November 2026
The platform owner requested a Skip for now option during initial two-step verification setup. This is implemented as a password-authenticated session with enrollment deferred, not as verified MFA. Enabled accounts still require a code, and deferred sessions lose their bypass as soon as MFA is enabled.

## Service catalog revision — 27 November 2026
- A service is either a single service or a package of up to 30 named service items.
- Package items carry their own amount, charge category and VAT treatment. Package prices are the sum of items; current entry prices exclude VAT.
- Adding a package to a quotation/invoice expands its items into editable, separately taxed lines. Saved documents retain their prices independently of later catalog edits.
- Starting a package job snapshots its item names as ordered checklist steps, alongside document requirements. These are steps within one job, not independently assigned child jobs.
- Categories form a tenant-owned parent/child tree: for example Visa / Employment Visa / Inside UAE. Single services and packages can use any category. Category editing supports rename and moving to another parent, with circular relationships rejected.
- Existing flat category values are migrated to top-level categories. Apply migrations and runtime grants when upgrading.
- Package items are local to the package, not live links to other catalog records. Editing a single service does not change package prices. Nested packages, optional add-ons, per-item assignees and package-level price overrides are not part of this revision.

## Service locations — 27 November 2026
- Single services and packages select a location from a tenant-owned ServiceLocation table, or General / not location-specific. Owners and users with services.manage can add and rename custom locations from Services. No static emirate list is used.
- The same service name can exist once per location within a tenant, with independent fees/package items. Location describes the service jurisdiction, not the typing center branch.
- Catalog lists, search, quotation/invoice item descriptions and default job titles show the location. Saved financial descriptions keep their original location when the catalog later changes.
- Existing assigned locations are migrated into table records and linked by tenant-scoped foreign keys; unassigned services remain general. Renaming a location updates linked catalog labels without changing saved jobs or billing descriptions. No government prices are preloaded or inferred.

## Service setup navigation — 27 November 2026
- Dedicated Service categories and Service locations pages appear in the Management sidebar for users with services.manage. Direct page access enforces the same permission.
- Services and the service editor contain selectors and links to these pages; category/location management forms are no longer embedded in them.
- Service categories support confirmed deletion for users with services.manage. Categories with child categories or assigned services (including archived services) must be reassigned/cleared first. Deletions enforce tenant scope and subscription write access and are idempotent and audited.

## Package estimated amount — 27 November 2026
For packages, estimated amount equals the sum of item amounts before VAT. The editor displays this subtotal automatically and hides the separate manual estimated-cost input. On save, the server derives estimatedCost from that subtotal, ignoring any supplied manual value. Single-service estimated cost remains separate. VAT and the VAT-inclusive total remain visible separately.

## Service detail navigation — 27 November 2026
Service list links open a read-only detail view with category, location, status, charges/package items, VAT totals and document requirements. Single-service cost remains permission-gated. Edit service is shown only with services.manage and a writable subscription; edit/new URLs enforce services.manage on the server, and saves retain the existing write permission/subscription checks.

## Custom domain revision — 28 November 2026
Platform administrators can attach one verified custom domain per tenant. Slugs remain internal and automatic. TXT ownership verification, server DNS routing checks, tenant-bound login, approved-domain HTTPS, disconnect/replacement, and periodic re-verification are included. Existing role and branch permissions remain enforced.

## Owner onboarding revision — 28 November 2026
Tenant owners are provisioned directly with name, email and password by the platform owner. No email is sent for this flow. Platform controls support password replacement, owner-login disable/enable and tenant-wide disable/enable. Existing staff invitations remain supported. Saved password hashes are never displayed; Show/Hide applies only to entered passwords.

## Employee login revision — 28 November 2026
Staff access is managed in Employees instead of a separate Team members page. Collect basic employee details first; the employee profile then offers Login & permissions with direct email/password creation, a staff role, branch access and enable/disable. Existing tenant staff logins can be linked without changing their password. Account creation sends no invitation email. Both employees.manage and users.manage are required; owner/self access changes, cross-tenant records, unauthorized branches and user-limit overflow are rejected. Saving login access revokes existing sessions. Password changes remain available to staff in their own profile. Legacy Team members URLs redirect to Employees; outstanding invitation acceptance remains supported.
