# Hetzner production deployment

Production: https://erp.heyinler.com on 116.202.101.82 (ARM64).

GitHub Actions runs isolated PostgreSQL security/workflow and browser tests, builds ARM64 application and maintenance images, then publishes commit-SHA tags to GHCR. Successful main-branch builds deploy using a dedicated forced-command SSH key. Pull requests only run tests. Workflow dispatch can redeploy main. Do not run a GitHub runner or production builds on this server.

## Server layout

`/opt/typing-center-erp/.env` contains production secrets (root-only, never committed). `compose.production.yaml`, `Caddyfile`, and `init-db.sh` are installed from this directory. Changes to those files or the host deployment scripts require an explicit server configuration update; normal application changes deploy automatically. The forced command `/usr/local/sbin/typing-erp-deploy` accepts only a full commit SHA and receives a short-lived registry token on stdin. No personal SSH key is stored in GitHub.

Images use separate `runner` and `tools` Dockerfile targets. Only the tools container receives the migration-owner URL. The web app uses `typing_erp_app`, a NOSUPERUSER/NOBYPASSRLS role; migrations and grants run before starting the new application. Named database, upload, and Caddy volumes survive container replacement.

The database and app ports bind to server localhost. Only SSH and Caddy HTTP/HTTPS need public access. Caddy provisions/renews HTTPS after DNS points to this server. Production cookies require HTTPS.

GitHub secrets: `HETZNER_DEPLOY_KEY`, `HETZNER_KNOWN_HOSTS`. Workflow permissions grant packages write only to the build job, read to the deploy job. Actions are pinned to commit SHAs.

## Releases and recovery

A host lock serializes deployments. Each update takes a database/upload backup before migrations and checks application health. A failed application startup restores the previous image when available; **it does not undo database migrations**. Use additive/backward-compatible schema changes. Failed migrations stop deployment. `.current-release` and `.previous-release` record successful versions. Recovery of an incompatible schema requires a separately planned restore, not automatic rollback.

Daily local backups are stored root-only under `/opt/typing-center-erp/backups` and retained for seven days. Local backups protect against deployment mistakes but not server loss. Configure separate off-server backup storage before relying on this for live customer data. Uploads and database snapshots are taken sequentially; pause writes for a strictly coordinated restore point. Keep a separate protected copy of `.env` (especially AUTH_SECRET).

## Mac database access

Open an SSH tunnel using your personal key:

```sh
ssh -N -L 15432:127.0.0.1:5432 -i ~/.ssh/typing_center_erp_hetzner root@116.202.101.82
```

Connect your database client to `127.0.0.1:15432`, database `typing_center_erp`. Database credentials are separate from SSH. Routine SQL with the runtime role remains subject to RLS; use a transaction and explicit tenant context. The migration-owner account bypasses RLS and is for deliberate maintenance only. Never expose port 5432 publicly or use the production database for automated tests.

## First setup and email

Production begins empty; demo data is never seeded. Create the initial platform administrator through `scripts/create-admin.ts` in the tools container with credentials supplied via environment. Use the platform console to configure plans and create real businesses.

Configure SMTP_URL/MAIL_FROM on the server to enable email. The per-tenant notification worker is documented in `docs/BLUEPRINT_IMPLEMENTATION.md`; no emails are sent until configured. Schedule workers independently of web requests, with only one worker per tenant at a time.

## Tenant custom domains

Set `CUSTOM_DOMAIN_IPV4=116.202.101.82` in the server `.env`. The main APP_URL/SITE_HOST stays `erp.heyinler.com`; platform administration, invitations and password-reset emails keep using that canonical origin. Tenant login cookies are host-only, so users sign in separately on their custom domain. No cross-domain session sharing is enabled.

In Platform → Tenants, create a tenant with an optional domain or expand Manage → Custom domain. Slugs are generated on the server and no longer entered manually. Each tenant has one globally unique domain. Add the exact TXT ownership record and either CNAME to the main host or A to the configured IPv4. Remove conflicting A/AAAA records and use DNS-only mode. Click Verify connection; only verified, active tenants pass Caddy's HTTPS permission check. Certificates are obtained on the first HTTPS visit and renewed by Caddy. DNS propagation, CAA restrictions and ACME rate limits can delay issuance; “DNS verified” is not a claim that a certificate has already been issued.

The internal `/api/internal/domain-allowed` endpoint must remain blocked at the public proxy. It is called only over Docker's private network. Caddy enforces SNI/Host agreement. Unknown/expired domains and cross-tenant routes fail closed; branch/role checks still apply to every operation. The minimal SECURITY DEFINER routing function returns only the verified tenant ID and public name. Domain records and verification tokens remain platform-only under RLS.

Install `deploy/reverify-domains.sh` as `/usr/local/sbin/typing-erp-domains` and run it every six hours using root cron. It uses the deployed tools image and runtime DB role. Successful DNS checks grant a seven-day routing lease; failures revoke routing immediately and remain eligible for later automatic retries. If the worker stops, leases expire after seven days. Keep the TXT record in DNS. Disconnecting or changing a domain immediately removes its app access (a previously issued certificate may remain in Caddy storage).

When updating host configuration, copy the reviewed Compose/Caddy files to `/opt/typing-center-erp`, validate the Caddyfile, recreate the proxy to load mount changes, and install the recheck cron. GitHub image deployments do not automatically copy host configuration files.
