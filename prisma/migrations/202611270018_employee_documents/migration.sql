ALTER TABLE "Employee" ADD COLUMN "employmentStatus" TEXT NOT NULL DEFAULT 'unspecified', ADD COLUMN "probationEndsOn" TEXT;
CREATE TABLE "EmployeeDocument" (
 id TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL, "employeeId" TEXT NOT NULL,
 kind TEXT NOT NULL, number TEXT NOT NULL, "visaType" TEXT NOT NULL DEFAULT '', issuer TEXT NOT NULL DEFAULT '',
 "issuedOn" TEXT, "expiresOn" TEXT, notes TEXT NOT NULL DEFAULT '',
 UNIQUE("tenantId",id),
 FOREIGN KEY("tenantId","employeeId") REFERENCES "Employee"("tenantId",id) ON DELETE CASCADE,
 CHECK(kind IN ('passport','emirates_id','visa','labour_card','insurance','other')),
 CHECK("issuedOn" IS NULL OR "expiresOn" IS NULL OR "expiresOn">="issuedOn")
);
CREATE INDEX employee_document_lookup ON "EmployeeDocument"("tenantId","employeeId");
ALTER TABLE "EmployeeDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmployeeDocument" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "EmployeeDocument" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
