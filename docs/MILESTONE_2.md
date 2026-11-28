# Milestone 2 — implemented core operations

## Workflow

1. Create an individual/company customer, add contacts, address, optional TRN, and linked applicants.
2. Create catalog services with separate government/service/other charges, bilingual descriptions, explicit VAT classifications, estimated cost, and required documents.
3. Create jobs directly or from accepted quotations. Select a customer, branch, service, applicant and active assignee. Complete checklists and record application references, due dates and status history.
4. Create a quotation draft with catalog or custom lines. Review quantity, unit price, absolute per-line discount and VAT. Issue, accept/reject/cancel/expire, or create a new revision while preserving the previous version.
5. Convert an accepted quotation exactly once to an invoice draft, optionally creating one job per distinct catalog service. Review and issue the invoice.
6. Record cash, bank or card receipts. Allocate to multiple outstanding invoices for the same customer and branch, or retain funds as advances. Allocate advances later.
7. Issue partial/full quantity-based credit notes with a reason. Any payment exceeding the reduced invoice amount is automatically released to its originating receipt as an available advance. Refund only available funds. A reversal corrects an entire erroneous receipt, releases its allocations and reopens invoice balances; receipts with prior adjustments cannot be reversed.

Financial documents and payment ledgers are immutable after issuance. Corrections use new credit/refund/reversal records, not deletion. The customer statement distinguishes invoice balances from available advances. Invoice payment status does not control job status.

## Access and integrity

- Operational tables use tenant RLS and explicitly exclude platform-admin context. The SaaS owner portal only reads account/usage metadata.
- Each branch-bound action, download and lookup checks current branch access. Typing staff see assigned jobs and their own invoice drafts; an invoice-list status filter cannot bypass this restriction.
- New permissions: customer editing, catalog viewing/management, document upload, quotation viewing, viewing payments, reversing payments, and viewing/assigning all branch jobs. Shipped role presets receive the appropriate additions; custom roles must be granted new permissions explicitly. `jobs.assign` allows broad branch job visibility; mutation also requires `jobs.manage`.
- Composite foreign keys prevent cross-tenant links. Allocation constraints require an issued invoice and matching receipt customer/branch. Database triggers protect financial history and maintain attachment storage usage.
- Every business mutation carries a UUID request key and payload fingerprint. Replaying a committed request returns its original result; changing its payload is rejected. Serializable transactions protect allocation balances, document sequences, quotas and conversion races. Serialization conflicts ask the user to retry safely.
- Money uses decimal arithmetic, two-decimal HALF_UP rounding per line, quantities up to three decimals, and consistent final-credit residual rounding. All amounts are AED.
- Document sequence prefixes/start numbers are configurable per branch/type before first issuance, then locked. Numbers are unique tenant-wide.
- Issuance snapshots customer, seller, branch, logo, pricing, VAT, and terms. Later profile changes do not alter issued PDFs. Receipts preserve their initial allocation references; later allocations have their own history.

## Private files and PDFs

PDF/PNG/JPEG uploads are limited to 5 MB with file-signature validation. Their expiry dates are visible and flagged when expired or within 30 days; scheduled reminders remain milestone 4. Customer-level files require sensitive-document permission; job-linked files additionally require that job’s branch/assignment access.

Local storage defaults to `.data/uploads`; Docker persists this in `private_uploads`. To use S3-compatible storage set `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY`. Use a private bucket. The application proxies authorized downloads and never exposes storage keys publicly. The database tracks uploaded bytes plus logo size for plan quotas. Upload object writes and PostgreSQL transactions cannot be atomic: a failed transaction can leave an unreferenced object; reconcile objects against `Asset.storageKey` with a conservative retention window during maintenance. Do not delete objects while an upload transaction is still in progress.

PDFs use bundled OFL-licensed Noto Arabic/Latin fonts and Chromium to preserve Arabic shaping and pagination. `CHROME_PATH` selects the browser (macOS Chrome or `/usr/bin/chromium` by default). Docker installs Chromium. Rendering is limited to one PDF per process; simultaneous requests receive a retryable 503. Only escaped, local HTML/data is rendered; external network requests are blocked. The rootless Docker renderer uses `PDF_NO_SANDBOX=true` for container compatibility; configure Chromium sandbox support if your hosting runtime permits it.

Backups must include **both PostgreSQL and the private upload volume/bucket**. The SQL-only backup script cannot recover attachment content by itself. Keep coordinated backup retention and test restoring files along with database metadata.

## Tax fields and boundaries

Supported line classifications are standard 5%, zero-rated, exempt and outside scope. Amounts are tax-exclusive; discounts reduce the taxable base. A valid business TRN is required before issuing standard-rated documents. The app does not infer tax classification from the charge label. Government disbursements and reimbursements can have different VAT treatment: [FTA clarification](https://www.tax.gov.ae/en/content/disbursements.reimbursements.aspx).

Documents include seller/customer particulars, document sequence, issue/supply dates, quantities/prices, discounts, VAT and AED totals. Production invoice configuration must be reviewed against [FTA Executive Regulation, Article 59](https://tax.gov.ae/DataFolder/Files/Pdf/Executive%20Regulation%20of%20Federal%20Decree%20Law%20No%208%20of%202017%20-%20Publish-new-2.pdf). Generated PDFs do **not** implement structured UAE eInvoicing transmission or accredited-provider integration; those remain deferred in the agreed scope. [Official eInvoicing guidance](https://mof.gov.ae/en/about-us/initiatives/einvoicing/0/).

Refunds, payment methods and application references are recorded manually; no bank, card-network, or government portal calls are made. Approval queues, expenses, supplier finance, cash closing, commissions, scheduled notifications and consolidated reporting belong to milestones 3/4. Credits/refunds currently require the relevant privileged role directly.

## Validation

Automated tests cover decimal rounding, retained snapshots, issuance immutability, exactly-once conversion and receipt replay, partial payments and advances, over-allocation rejection, quantity-limited credits, release/refund/reversal behavior, concurrent allocation races, checklist transitions, job assignments, RLS, branch/role denial, authenticated file downloads, bilingual PDFs, responsive forms and the complete customer-to-payment browser workflow. Milestone 1 regression tests remain in the suite.
