
CREATE TABLE "ServiceCategory" (
 id TEXT PRIMARY KEY,
 "tenantId" TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 "parentId" TEXT,
 UNIQUE ("tenantId",id),
 UNIQUE ("tenantId","parentId",name),
 FOREIGN KEY ("tenantId","parentId") REFERENCES "ServiceCategory"("tenantId",id),
 CHECK ("parentId" IS DISTINCT FROM id)
);
CREATE UNIQUE INDEX service_category_root_name ON "ServiceCategory"("tenantId",name) WHERE "parentId" IS NULL;
ALTER TABLE "Service" ADD COLUMN "categoryId" TEXT;
INSERT INTO "ServiceCategory"(id,"tenantId",name)
SELECT 'cat_' || md5("tenantId" || ':' || category), "tenantId", category FROM "Service" GROUP BY "tenantId",category;
UPDATE "Service" s SET "categoryId"=c.id FROM "ServiceCategory" c WHERE c."tenantId"=s."tenantId" AND c.name=s.category;
ALTER TABLE "Service" ADD CONSTRAINT service_category_fk FOREIGN KEY ("tenantId","categoryId") REFERENCES "ServiceCategory"("tenantId",id);
ALTER TABLE "ServiceCategory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ServiceCategory" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ServiceCategory" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
