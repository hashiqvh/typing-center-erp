-- CreateTable
CREATE TABLE "CustomerDocument" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "visaType" TEXT NOT NULL DEFAULT '',
    "issuingCountry" TEXT NOT NULL DEFAULT '',
    "issuedOn" TEXT,
    "expiresOn" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "assetId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Employee" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT,
    "staffNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "jobTitle" TEXT NOT NULL,
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "joinedOn" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerDocument_tenantId_customerId_idx" ON "CustomerDocument"("tenantId", "customerId");

-- CreateIndex
CREATE INDEX "CustomerDocument_tenantId_expiresOn_idx" ON "CustomerDocument"("tenantId", "expiresOn");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerDocument_tenantId_id_key" ON "CustomerDocument"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_tenantId_id_key" ON "Employee"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_tenantId_staffNumber_key" ON "Employee"("tenantId", "staffNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_tenantId_userId_key" ON "Employee"("tenantId", "userId");


ALTER TABLE "CustomerDocument" ADD CONSTRAINT "CustomerDocument_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "CustomerDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomerDocument" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CustomerDocument" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "Employee" ADD CONSTRAINT "Employee_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Employee" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Employee" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Employee" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "CustomerDocument" ADD CONSTRAINT document_customer_fk FOREIGN KEY ("tenantId","customerId") REFERENCES "Customer"("tenantId",id);
ALTER TABLE "CustomerDocument" ADD CONSTRAINT document_asset_fk FOREIGN KEY ("tenantId","assetId") REFERENCES "Asset"("tenantId",id);
ALTER TABLE "Employee" ADD CONSTRAINT employee_branch_fk FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId",id);
ALTER TABLE "Employee" ADD CONSTRAINT employee_user_fk FOREIGN KEY ("tenantId","userId") REFERENCES "Membership"("tenantId","userId");
