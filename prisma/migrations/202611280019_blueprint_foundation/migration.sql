CREATE TABLE "Applicant" (
 id TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL, "customerId" TEXT NOT NULL,
 name TEXT NOT NULL, relationship TEXT NOT NULL DEFAULT 'self', passport TEXT NOT NULL DEFAULT '', "emiratesId" TEXT NOT NULL DEFAULT '', active BOOLEAN NOT NULL DEFAULT true,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 UNIQUE("tenantId",id), FOREIGN KEY("tenantId","customerId") REFERENCES "Customer"("tenantId",id)
);
CREATE INDEX applicant_customer ON "Applicant"("tenantId","customerId");
CREATE TABLE "ServicePrice" (
 id TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL, "branchId" TEXT NOT NULL, "serviceId" TEXT NOT NULL, component TEXT NOT NULL,
 amount DECIMAL(14,2) NOT NULL CHECK(amount>=0), UNIQUE("tenantId",id), UNIQUE("tenantId","branchId","serviceId",component),
 FOREIGN KEY("tenantId","branchId") REFERENCES "Branch"("tenantId",id), FOREIGN KEY("tenantId","serviceId") REFERENCES "Service"("tenantId",id)
);
CREATE TABLE "ApplicationWorkflow" (
 id TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL, "serviceId" TEXT NOT NULL, statuses TEXT[] NOT NULL,
 UNIQUE("tenantId",id), UNIQUE("tenantId","serviceId"), FOREIGN KEY("tenantId","serviceId") REFERENCES "Service"("tenantId",id)
);
ALTER TABLE "Bill" ADD COLUMN "applicantRecordId" TEXT, ADD COLUMN "clonedFromId" TEXT;
ALTER TABLE "Bill" ADD FOREIGN KEY("tenantId","applicantRecordId") REFERENCES "Applicant"("tenantId",id);
ALTER TABLE "Bill" ADD FOREIGN KEY("tenantId","clonedFromId") REFERENCES "Bill"("tenantId",id);
ALTER TABLE "Job" ADD COLUMN "applicantRecordId" TEXT, ADD COLUMN "componentKey" TEXT, ADD COLUMN workflow JSONB, ADD COLUMN "submittedAt" TIMESTAMP(3), ADD COLUMN "expiresAt" TIMESTAMP(3);
ALTER TABLE "Job" ADD FOREIGN KEY("tenantId","applicantRecordId") REFERENCES "Applicant"("tenantId",id);
CREATE UNIQUE INDEX job_invoice_component ON "Job"("tenantId","billId","componentKey") WHERE "componentKey" IS NOT NULL;
ALTER TABLE "Asset" ADD COLUMN "documentType" TEXT NOT NULL DEFAULT 'other', ADD COLUMN "uploadedBy" TEXT, ADD COLUMN "applicantRecordId" TEXT;
ALTER TABLE "Asset" ADD FOREIGN KEY("tenantId","applicantRecordId") REFERENCES "Applicant"("tenantId",id);
DO $$ DECLARE t TEXT; BEGIN
 FOREACH t IN ARRAY ARRAY['Applicant','ServicePrice','ApplicationWorkflow'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_isolation ON %I USING ("tenantId"=current_setting(''app.tenant_id'',true) AND current_setting(''app.platform'',true)=''false'') WITH CHECK ("tenantId"=current_setting(''app.tenant_id'',true) AND current_setting(''app.platform'',true)=''false'')',t);
 END LOOP;
END $$;
