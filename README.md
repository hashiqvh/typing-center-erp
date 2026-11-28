# Counter — Typing Center ERP

Multi-tenant UAE typing center SaaS. Milestones 1–3 implement the SaaS foundation, daily operations and operational finance. The full agreed scope is in [docs/PRODUCT_PLAN.md](docs/PRODUCT_PLAN.md).

## Implemented

- Next.js 16 / React 19 / TypeScript; PostgreSQL with Prisma 7 and the pg adapter.
- Separate platform and tenant sign-in, scrypt password hashing, opaque hashed server sessions, 12-hour expiry, logout/revocation, password reset, database-backed attempt limits.
- Optional platform TOTP enrollment with a skip-for-now option; verification is required once enabled; encrypted secrets, replay protection, audited operator recovery.
- Tenant onboarding, protected owner invitation, manual subscription payments, plans/quotas, trials, expiry/read-only state and administrative suspension.
- Multiple branches, scoped memberships, preset/custom role permissions, last-owner protection and atomic ownership transfer.
- Company details, PNG/JPEG logo, brand colors and per-user light/dark/system appearance.
- Append-only audit events, authorized configuration export, health endpoint and backup script.
- PostgreSQL RLS for tenant tables, non-privileged runtime account, and cross-tenant role foreign keys.

- Customers and linked applicants, contacts, private documents and expiry flags.
- Service catalog, assigned jobs/checklists/history, quotations/revisions and invoice conversion.
- Immutable issued invoices, credit notes, receipts, advances, allocation/refund/reversal history and customer statements.
- Bilingual English/Arabic PDF downloads, per-branch numbering and idempotent financial writes.

See [milestone 2 workflow and architecture](docs/MILESTONE_2.md) for the operational details.

## Local development

Requires Node 22.12+ and PostgreSQL 17 (local PostgreSQL 14+ also supported). `npm ci` installs dependencies.

1. Copy `.env.example` to `.env`, set unique database credentials and a random `AUTH_SECRET` of at least 32 characters.
2. Create database `typing_center_erp`, plus a login role `typing_erp_app` with `NOSUPERUSER NOBYPASSRLS`. `DIRECT_DATABASE_URL` is the migration owner; `DATABASE_URL` is the runtime role.
3. Run `npm run db:generate`, `npm run db:migrate`, then `npx tsx scripts/apply-grants.ts`.
4. Set `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12+ characters), optionally `ADMIN_NAME`, then run `npm run admin:create`. Do not reuse a customer account.
5. Run `npm run dev`; open http://localhost:3000/platform/login. Enroll an authenticator or choose Skip for now, create a plan, then create a tenant and share its owner invitation.

For this workspace, an isolated local database and demo were already created. Credentials are in ignored `.env.demo`; do not commit or reuse them in production. Tenant sign-in is `/login`. Platform sign-in is `/platform/login` and offers MFA enrollment or Skip for now.

Optional local demo: set `DEMO_PASSWORD` and run `npm run db:seed`. This creates Al Noor Typing Center and `owner@example.test`. Rerunning does not reset existing passwords. Demo seed refuses production. `scripts/local-db.py` is an optional macOS-local bootstrap for an already-running PostgreSQL superuser; it refuses to overwrite an existing project database.

## Email and account recovery

Set `SMTP_URL`, `MAIL_FROM` and canonical `APP_URL`. SMTP should use TLS and valid sender-domain configuration. Local development without SMTP exposes invitation/reset links in the relevant form. Production reset links are never returned to unauthenticated callers. Failed invitation emails offer a shareable link only to the authorized inviter.

Existing accounts must sign in before accepting an invitation. Invitations expire in seven days, and resending invalidates the previous link. Password reset expires in 30 minutes and revokes all sessions.

If a platform owner loses their authenticator, a trusted server operator can verify their identity and run `ADMIN_EMAIL=... CONFIRM_MFA_RESET=yes npx tsx scripts/reset-admin-mfa.ts`. This revokes sessions and records the reset. An enabled authenticator cannot be bypassed using Skip for now.

## Checks

- `npm run typecheck`
- `npm test` — real PostgreSQL RLS/foreign-key/audit/token checks plus crypto and permission tests. Uses the configured database, creates unique fixtures, and cleans them using the migration connection. Use a dedicated test database in CI.
- `npm run test:e2e` — real browser authentication, branching, custom roles, branding, tenant/role denial, expiry, MFA and onboarding. Requires local Chrome; set `CHROME_PATH` on Linux/other platforms. Starts/reuses a local dev server. Creates and cleans unique test fixtures.
- `npm run build`

## Deployment

`compose.yaml` provisions PostgreSQL, a one-shot migration service and a non-root standalone app. Supply strong URL-safe `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `AUTH_SECRET`, canonical HTTPS `APP_URL`, and SMTP settings in your deployment environment. Run `docker compose up -d --build`. Expose only an HTTPS reverse proxy; the app binds to loopback port 3000 and Postgres is not published. Production cookies require HTTPS. Preserve the database volume. Create the administrator with the build image and the runtime database URL; configure your first plan in the portal.

Migration credentials are only passed to the migration service. Never run the application with a PostgreSQL superuser, table owner, or BYPASSRLS role. New migrations introducing tables require grants. The invitation lookup is narrowly scoped to a high-entropy hashed token and uses an explicit UTC comparison.

Check `/api/health` for readiness. Ship server errors to your deployment log collector and alert on health failures, backup failures, disk use and database connection exhaustion. Transactions use serializable isolation; conflicts return a retry message rather than silently losing updates.

## Backup and restoration

Schedule `scripts/backup.sh` daily using a dedicated backup role with access to all tenant rows. Set `BACKUP_DATABASE_URL` and `BACKUP_DIRECTORY`. Encrypt and copy dumps off-server, keep daily/weekly retention, and alert if upload fails. The script only creates the dump; remote storage credentials, encryption and scheduling are deployment configuration.

Restore into a **new empty database**, never over production: `pg_restore --no-owner --dbname=<new-database-url> <dump>`. Reapply runtime grants, point a staging app to the restored database, verify tenant counts and logins, and record the recovery time. Tenant-level configuration export is not a complete database restore mechanism.

## Milestone boundaries and implementation notes

Milestones 1–3 are implemented locally. Commissions, scheduled reminders and advanced reporting remain milestone 4. The current financial features are operational finance, not a full general ledger. Structured eInvoicing and government integrations remain deferred.

Run migrations and reapply grants when updating an existing installation. PostgreSQL stores small company logos (500 KB limit), immutable document snapshots and private-file metadata; attachment content is stored in the private upload directory or configured S3-compatible bucket. Back up both database and uploads. Configure `CHROME_PATH` for PDF generation; Docker installs Chromium and mounts persistent private uploads. See [milestone 2 notes](docs/MILESTONE_2.md) for storage, VAT classifications, and browser runtime details.

The UI is English; financial PDFs and stored business/service names support Arabic. Roles apply immediately and membership changes revoke affected sessions. Demo prices are illustrative. Subscription payments do not automatically renew accounts: the platform owner updates the renewal date explicitly.

Local checks cover business workflows and permissions. Live SMTP, S3 provider access, HTTPS hosting, Docker runtime, off-server backups and alert routing still require deployment environment verification.

## Milestone 3

Suppliers, approved expenses, partial supplier payments, corrections, accounts/direct income, cash shifts and daily closing are available. Customer credit/refund actions now require approval. Customer passport/visa/company records and internal employees are included. See [milestone 3 workflows](docs/MILESTONE_3.md). Tenant and platform screens include a light/dark toggle.
