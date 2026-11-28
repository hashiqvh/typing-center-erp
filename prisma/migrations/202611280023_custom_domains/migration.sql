CREATE TABLE "TenantDomain" (
 "id" TEXT PRIMARY KEY,
 "tenantId" TEXT NOT NULL UNIQUE REFERENCES "Tenant"("id") ON DELETE CASCADE,
 "hostname" TEXT NOT NULL UNIQUE,
 "verificationToken" TEXT NOT NULL,
 "verifiedAt" TIMESTAMP(3),
 "verifiedUntil" TIMESTAMP(3),
 "lastCheckedAt" TIMESTAMP(3),
 "lastError" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE "TenantDomain" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TenantDomain" FORCE ROW LEVEL SECURITY;
CREATE POLICY domain_admin ON "TenantDomain" USING (current_setting('app.platform',true)='true') WITH CHECK (current_setting('app.platform',true)='true');
-- Public routing exposes only a verified tenant's public name and identifier.
CREATE FUNCTION lookup_tenant_domain(host text) RETURNS TABLE("tenantId" text, "name" text)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
 SELECT t.id,t.name FROM "TenantDomain" d JOIN "Tenant" t ON t.id=d."tenantId"
 WHERE d.hostname=host AND d."verifiedUntil">now() AND t.status='active'
$$;
REVOKE ALL ON FUNCTION lookup_tenant_domain(text) FROM PUBLIC;
