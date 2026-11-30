CREATE TABLE "Package" (
  id TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  "arabicName" TEXT NOT NULL DEFAULT '',
  "serviceIds" JSONB NOT NULL DEFAULT '[]',
  price DECIMAL(14,2) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("tenantId", id),
  UNIQUE ("tenantId", name)
);
ALTER TABLE "Package" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Package" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Package" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
