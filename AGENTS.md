<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Project conventions
- Read docs/PRODUCT_PLAN.md for scope. Milestones 1–3 are implemented. Read docs/MILESTONE_3.md for financial workflow boundaries.
- Preserve tenantAccess authorization on every tenant read/write and scoped transactions for RLS.
- Never use DIRECT_DATABASE_URL in application request handlers. The runtime role must be non-owner, NOSUPERUSER and NOBYPASSRLS.
- Keep monetary values decimal and tenant foreign keys scoped when adding financial modules.
- Run typecheck, PostgreSQL security tests, relevant browser tests and production build for authentication/permission changes.
- Postman CLI is installed and available for API engineering work.

- Operational mutations live in src/lib/operations.ts; use the existing idempotency, immutable billing snapshots, branch checks, and signed allocation ledger.
- SQL migrations contain additional composite foreign keys, RLS policies, and integrity triggers not represented as Prisma relations. Preserve these in future migrations.

- Finance logic is in finance-operations.ts and finance-ledger.ts. Preserve approval separation, signed immutable movements, cash shift checks and closed-period locks. Do not bypass the approval request path for customer credits/refunds.
