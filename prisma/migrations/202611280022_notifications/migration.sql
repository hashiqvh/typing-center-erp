ALTER TABLE "Tenant" ADD COLUMN "workflowSettings" JSONB NOT NULL DEFAULT '{}';
CREATE TABLE "Notification" (
 id TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL, "branchId" TEXT NOT NULL, "customerId" TEXT NOT NULL, "actorId" TEXT NOT NULL REFERENCES "User"(id), kind TEXT NOT NULL,"entityId" TEXT, recipient TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, attachments JSONB NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,"scheduledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"sentAt" TIMESTAMP(3),error TEXT NOT NULL DEFAULT '',"dedupeKey" TEXT NOT NULL, automatic BOOLEAN NOT NULL DEFAULT false,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE("tenantId",id), UNIQUE("tenantId","dedupeKey"), FOREIGN KEY("tenantId","branchId") REFERENCES "Branch"("tenantId",id), FOREIGN KEY("tenantId","customerId") REFERENCES "Customer"("tenantId",id), CHECK(status IN ('queued','sending','sent','failed','suppressed'))
);
CREATE INDEX notification_dispatch ON "Notification"("tenantId",status,"scheduledAt");
ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Notification" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Notification" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
