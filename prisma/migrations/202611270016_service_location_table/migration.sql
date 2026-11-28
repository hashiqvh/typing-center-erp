
CREATE TABLE "ServiceLocation" (
 id TEXT PRIMARY KEY,
 "tenantId" TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 UNIQUE ("tenantId",id),
 UNIQUE ("tenantId",name)
);
ALTER TABLE "Service" DROP CONSTRAINT service_location_valid;
ALTER TABLE "Service" ADD COLUMN "locationId" TEXT;
INSERT INTO "ServiceLocation"(id,"tenantId",name)
SELECT 'loc_' || md5("tenantId" || ':' || location), "tenantId", location FROM "Service" WHERE location <> '' GROUP BY "tenantId",location;
UPDATE "Service" s SET "locationId"=l.id FROM "ServiceLocation" l WHERE l."tenantId"=s."tenantId" AND l.name=s.location;
ALTER TABLE "Service" ADD CONSTRAINT service_location_fk FOREIGN KEY ("tenantId","locationId") REFERENCES "ServiceLocation"("tenantId",id);
ALTER TABLE "ServiceLocation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ServiceLocation" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ServiceLocation" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
