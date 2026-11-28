
CREATE TABLE "BankDetail" (
 id TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE CASCADE,
 "bankName" TEXT NOT NULL, "accountHolder" TEXT NOT NULL,
 "accountNumber" TEXT NOT NULL DEFAULT '', iban TEXT NOT NULL DEFAULT '', swift TEXT NOT NULL DEFAULT '',
 "isDefault" BOOLEAN NOT NULL DEFAULT false, active BOOLEAN NOT NULL DEFAULT true,
 UNIQUE("tenantId",id)
);
CREATE UNIQUE INDEX bank_default_per_tenant ON "BankDetail"("tenantId") WHERE "isDefault"=true;
ALTER TABLE "BankDetail" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BankDetail" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "BankDetail" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "Bill" ADD COLUMN "overallDiscount" DECIMAL(14,2) NOT NULL DEFAULT 0, ADD COLUMN "bankId" TEXT, ADD COLUMN "bankDetails" JSONB;
ALTER TABLE "Bill" ADD CONSTRAINT bill_bank_fk FOREIGN KEY("tenantId","bankId") REFERENCES "BankDetail"("tenantId",id);
UPDATE "Role" SET permissions=ARRAY(SELECT DISTINCT unnest(permissions||ARRAY['discounts.apply','pricing.override'])) WHERE name IN ('Branch manager','Accountant');
