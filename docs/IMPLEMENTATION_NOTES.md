
## Document workflow update — 27 November 2026

- Service detail pages offer **Create quotation** to users with `quotes.create`; services and package components are prefilled without modifying the catalog.
- Quotations and invoices use a compact grouped item table. Per-item discounts and an overall AED discount are supported. Overall discounts are allocated proportionally in whole cents, with residual cents distributed by largest remainder.
- New catalog/custom lines use VAT-inclusive prices. Standard-rated VAT is extracted from the discounted amount. Legacy lines without `taxInclusive` retain their exclusive calculations; issued snapshots remain immutable.
- `discounts.apply` controls discounts and `pricing.override` controls catalog price/tax overrides and custom lines. The server checks permissions and catalog values. Default Owner, Branch manager and Accountant roles can apply discounts/overrides; custom roles can be configured in Roles & permissions.
- **Bank details** under Management is restricted to `settings.manage`. Multiple accounts, a default, and archival are supported. Drafts save the selected bank details; issuance freezes them into the PDF snapshot. Quote revisions/conversions preserve them.
- The avatar/name opens **My profile** for name, appearance and password changes. Email is read-only. Password changes verify the current password, rate-limit attempts, and revoke other sessions. Existing platform authenticator setup is linked there.
- Migration `202611270017_document_options` adds bank RLS, scoped bank foreign keys, document metadata and default role permissions. Apply runtime grants after deployment.

### Business and branch navigation

A tenant is a typing-center business, not a branch. A user with one business now lands directly on its dashboard. Only users belonging to multiple businesses see **Switch business**. Owners and staff with multiple accessible branches see **Switch branch**; one-branch staff see the branch name only. The selection persists per business and scopes the overview and branch-based transaction lists, and defaults branch fields on new records. Customers, catalog services and business settings remain shared across branches. Branch access is validated server-side; selecting a branch never grants additional permissions. The profile returns to the business dashboard.

### Discount presentation refinement

Package headings show the package name; item fields show only the subservice name. Overall discounts appear separately in the document summary. Row prices, row totals and row VAT show the amounts before the overall discount. Accounting retains proportional allocation for final VAT/credits; the summary shows the VAT after discount and final payable amount. This presentation is shared by the editor, saved documents and PDFs. Overall AED discounts reduce the payable total by that exact amount, including when a draft contains legacy exclusive-price lines.

### PDF preview, save flow and payment on issuance

- Saving a record with an internal detail link automatically opens that record. Successful inline creates remount controlled fields, clear the form and refresh server data; failures preserve input. Invitation links remain available explicitly.
- Saved quotation/invoice drafts open a read-only document page. **Edit draft**, **Open PDF**, **Download PDF**, and the authorized issue action are available there. The embedded viewer loads the actual PDF and hides the thumbnail sidebar. Draft PDFs are labelled Draft, use current business/customer details, and do not allocate official numbers or post money.
- Quotation PDFs use a wider description column and larger text. They omit VAT-treatment terminology and the item VAT column; the final VAT calculation remains in the summary. Package headings appear once, with short subservice names below.
- Invoice issue forms default to **Payment received** for users with `payments.collect`. They select cash/bank/card and a matching branch account (or the existing default account behavior). Issuing, creating the receipt, allocating it to the invoice, and posting the money entry happen in the same scoped transaction. Failure rolls back all changes; idempotent retries do not duplicate income. **Unpaid / pay later** preserves the normal credit-sale flow. Draft saves and quotation conversion do not post money.

### Employee directory and records

The employee list has an Add employee action that opens a separate basic-details form. Saving opens the employee profile. Identity and insurance details are added afterward: passport, Emirates ID, visa type, labour card, insurance policy, issuing authority/provider, issue/expiry dates and notes. Renewals can be added as new records, while corrections can edit an existing record. Employment status (probation/permanent/contract) and probation end date are distinct from visa type. Records remain tenant- and branch-scoped under `employees.manage`; staff login linking retains `users.manage` checks. Migration `202611270018_employee_documents` adds employee documents with RLS and a composite employee foreign key.

Validation includes decimal discount/VAT/credit reconciliation, tenant isolation, immutable documents, paid issuance rollback/idempotency, employee document date validation and permissions, and browser flows for save navigation, PDF previews, automatic receipts, employee onboarding, branch selection and profiles. The ten-item Ajman package sample fits on one A4 page with the separate overall discount.

## Tenant custom domains — 28 November 2026

- Platform tenant creation accepts an optional custom hostname; slug generation is internal, normalized and collision-resistant.
- Manage → Custom domain supports saving/replacing, TXT + address verification, DNS status and disconnect. Duplicate hostnames are rejected. A replacement always requires fresh ownership proof.
- Verified hostnames display the tenant name at login and constrain login/session/membership and tenant routes. Platform administration stays on APP_URL. Existing canonical URLs continue working.
- Caddy on-demand HTTPS uses a private allowlist endpoint. Six-hour DNS rechecks and seven-day verification leases prevent indefinitely trusting a stale domain. See deploy/README.md for operator setup.

## Direct tenant owner login — 28 November 2026

Platform tenant creation now takes owner name, email and password and atomically provisions the owner membership. No owner invitation or email is sent. Existing accounts are never overwritten during provisioning. Legacy tenants with a pending owner invitation can create a login from tenant management; doing so invalidates pending owner invitations.

Platform administrators can set a new owner password, disable/re-enable an owner's tenant membership, or disable/re-enable the entire tenant. Password changes revoke sessions and reset tokens. Disable actions revoke sessions; disabled memberships cannot access the tenant. Only platform administrators may use these controls; tenant users retain the existing last-owner protections. Password fields offer Show/Hide for the newly entered value; saved passwords remain non-retrievable hashes. Resetting a shared account's password applies everywhere that email is used.
