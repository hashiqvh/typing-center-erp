# Business blueprint — agreed 28 November 2026

Extend the existing multi-tenant ERP without changing historical issued documents or balances. SaaS owner and business owner remain separate. Existing company support and custom roles remain available.

## Accepted decisions
- Four primary business templates: owner, branch manager, cashier, data entry operator. Permissions and branch access apply server-side.
- Customer name/mobile required; optional email/identity; duplicate warnings. Basic profiles shared, transactions scoped by branch.
- Separate applicants; one per new invoice. Family and company applicants supported.
- Central location catalogue and branch service-charge overrides. Government fees controlled by catalogue managers; staff adjust service charges only. Audit old/new prices.
- Packages can be sold whole or selected components. Preserve existing prices without guessing fee classifications.
- Inclusive VAT; overall discount separate visually and limited to eligible service charges for new documents.
- Explicit payments: issuing alone posts no receipt. Optional full/partial/split payments. Advances remain branch-specific; authorized transfers needed across branches.
- Session working date, draft cloning, quote extensions with history. Existing issued snapshots remain immutable.
- Permission-controlled unpaid/part-paid cancellation with reason; retained credit or reserved refund requiring a different manager/owner approval. Fully paid invoices use credit-note workflow.
- One application per selected service, assigned to invoice creator; configurable workflow and assignment history. Expiry separate from processing status.
- Central petty cash restricted to designated cashiers, separate from customer collections, retaining expense branch attribution.
- Email first with durable queue/history; SMS/WhatsApp deferred. Quotes valid14 days, reminder3 days before. Invoices due14 days, reminders0/7/14 days overdue. Expiry reminders30/7/1/0 days. Automatic sending disabled until configured/enabled.
- Operational and management reports with branch/date/employee filtering, CSV and print.

## Delivery sequence / verification
1. Roles, applicants, customers and pricing.
2. Document dates, cloning, payments and cancellation.
3. Applications and document expiry.
4. Central petty cash and email notifications.
5. Reporting and acceptance tests.

Every new tenant table requires forced RLS and composite tenant foreign keys. Financial mutations retain serializable transactions, idempotency, signed ledger and closed-period controls. No historical application/payment backfill. Verify permissions, accounting reconciliation, concurrency, browser workflows, PDFs, typecheck and production build.

## Progress
Implemented and locally validated on 28 November 2026. Database migrations through `202611280023_central_cash` are applied. TypeScript checking, all 33 database/workflow tests, all 11 browser tests, and the production build passed. Rendered invoice and quotation PDFs were visually checked. Tests use isolated tenants; existing business financial records were not backfilled. SMTP delivery remains a deployment setup step, as documented below.

## Operator guide

- **Roles & permissions → Create from a role template** adds a new role without replacing existing assignments. Data entry operator, Cashier and Branch manager templates are available; business Owner remains protected. Existing roles must be explicitly edited to grant new permissions.
- **Customers → Applicants** manages family/company applicants. New invoice drafts select or create one applicant. Historical invoices without an applicant remain readable.
- **Branch pricing** maintains service-charge overrides; location-specific government fees remain in Services. Select individual package components before adding them to a document.
- **Invoices** default to unpaid. Optional payment rows support partial/split collections. Cancellation retains credit or reserves it for independently approved refunds. Fully paid invoices continue to use the credit-note workflow.
- **Payments → Use credit at another branch** transfers and immediately allocates an advance to a same-customer invoice in another authorized branch. It posts no cash movement. Released credit returns to the original receipt.
- **Application workflows** configures statuses for new applications. Existing applications retain a workflow snapshot. Invoice issuance creates applications once; historical invoices are not backfilled.
- **Central petty cash** requires owner setup and designated operators with the corresponding role permission. Set up suppliers/categories in Finance, open a shift, create and submit an expense, obtain approval, then pay from central cash. Branch attribution is retained. Replenishment is an account transfer; initial funds can be entered as an opening balance in the funding account.
- **Notifications** queues email and displays delivery status. Financial documents attach their PDF; optional customer uploads can also be attached. Failed or interrupted sends require an explicit checked-delivery confirmation before retrying, to avoid duplicate delivery after an ambiguous SMTP response.
- **Reports** provides date/branch/employee filters, CSV export and printing. Invoiced sales and collections are separate. Existing service classifications are preserved; review catalogue government/service categories before relying on fee breakdowns.

## Email worker setup

Configure `SMTP_URL` and `MAIL_FROM` in the server environment. Enable automatic emails in Notifications only after testing the provider. No customer email is sent by migrations or tests.

Run `npm run notifications:work -- TENANT_ID OWNER_USER_ID` as a scheduled server task every minute for each enabled business. The worker uses the restricted application database role, verifies an active owner/subscription, queues due reminders, and processes up to 50 messages. It rechecks sender access, customer email and related record status before dispatch. Keep only one worker invocation per tenant running at a time. Monitor failed/sending rows in Notifications; check provider delivery logs before retrying an interrupted send.

Working dates are held in browser-tab session storage, keyed by the authenticated session and business. They persist across midnight and reset with a new login. Individual document overrides do not alter the working date unless “Use this date for next documents” is selected.

SMS, WhatsApp, OCR, external accounting and government API integrations remain outside this release. Production hosting, backups and SMTP provisioning are deployment configuration, not performed by this local implementation.
