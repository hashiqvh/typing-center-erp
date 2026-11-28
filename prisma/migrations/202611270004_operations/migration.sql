-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'individual',
    "name" TEXT NOT NULL,
    "arabicName" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "taxNumber" TEXT NOT NULL DEFAULT '',
    "identification" TEXT NOT NULL DEFAULT '',
    "companyId" TEXT,
    "contacts" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Service" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "arabicName" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL,
    "governmentFee" DECIMAL(14,2) NOT NULL,
    "serviceFee" DECIMAL(14,2) NOT NULL,
    "otherFee" DECIMAL(14,2) NOT NULL,
    "governmentTax" TEXT NOT NULL DEFAULT 'outside',
    "serviceTax" TEXT NOT NULL DEFAULT 'standard',
    "otherTax" TEXT NOT NULL DEFAULT 'standard',
    "estimatedCost" DECIMAL(14,2) NOT NULL,
    "checklist" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "applicantId" TEXT,
    "serviceId" TEXT NOT NULL,
    "assigneeId" TEXT NOT NULL,
    "billId" TEXT,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "reference" TEXT NOT NULL DEFAULT '',
    "dueAt" TIMESTAMP(3),
    "checklist" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "jobId" TEXT,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bill" (
    "createdBy" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "number" TEXT,
    "sourceQuoteId" TEXT,
    "parentId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "lines" JSONB NOT NULL,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "discount" DECIMAL(14,2) NOT NULL,
    "tax" DECIMAL(14,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "snapshot" JSONB,
    "terms" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT '',
    "supplyAt" TIMESTAMP(3) NOT NULL,
    "dueAt" TIMESTAMP(3),
    "issuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentSequence" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "nextValue" INTEGER NOT NULL DEFAULT 1,
    "used" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "DocumentSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Allocation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAdjustment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Operation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Operation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Customer_tenantId_name_idx" ON "Customer"("tenantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_tenantId_id_key" ON "Customer"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Service_tenantId_id_key" ON "Service"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Service_tenantId_name_key" ON "Service"("tenantId", "name");

-- CreateIndex
CREATE INDEX "Job_tenantId_branchId_status_idx" ON "Job"("tenantId", "branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Job_tenantId_id_key" ON "Job"("tenantId", "id");

-- CreateIndex
CREATE INDEX "JobEvent_tenantId_jobId_createdAt_idx" ON "JobEvent"("tenantId", "jobId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_storageKey_key" ON "Asset"("storageKey");

-- CreateIndex
CREATE INDEX "Asset_tenantId_customerId_idx" ON "Asset"("tenantId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_tenantId_id_key" ON "Asset"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Bill_tenantId_branchId_kind_status_idx" ON "Bill"("tenantId", "branchId", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_tenantId_id_key" ON "Bill"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_tenantId_number_key" ON "Bill"("tenantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_tenantId_sourceQuoteId_key" ON "Bill"("tenantId", "sourceQuoteId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentSequence_tenantId_branchId_kind_key" ON "DocumentSequence"("tenantId", "branchId", "kind");

-- CreateIndex
CREATE INDEX "Receipt_tenantId_branchId_customerId_idx" ON "Receipt"("tenantId", "branchId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_tenantId_id_key" ON "Receipt"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_tenantId_number_key" ON "Receipt"("tenantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_tenantId_branchId_reference_key" ON "Receipt"("tenantId", "branchId", "reference");

-- CreateIndex
CREATE INDEX "Allocation_tenantId_invoiceId_idx" ON "Allocation"("tenantId", "invoiceId");

-- CreateIndex
CREATE INDEX "Allocation_tenantId_receiptId_idx" ON "Allocation"("tenantId", "receiptId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAdjustment_tenantId_id_key" ON "PaymentAdjustment"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAdjustment_tenantId_number_key" ON "PaymentAdjustment"("tenantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Operation_tenantId_key_key" ON "Operation"("tenantId", "key");


-- Tenant isolation applies to operational data; the platform portal is deliberately excluded.
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Customer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Customer" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Customer" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "Service" ADD CONSTRAINT "Service_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Service" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Service" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Service" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "Job" ADD CONSTRAINT "Job_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Job" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Job" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Job" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "JobEvent" ADD CONSTRAINT "JobEvent_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "JobEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "JobEvent" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "JobEvent" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Asset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Asset" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Asset" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Bill" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Bill" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Bill" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "DocumentSequence" ADD CONSTRAINT "DocumentSequence_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "DocumentSequence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DocumentSequence" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "DocumentSequence" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Receipt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Receipt" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Receipt" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Allocation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Allocation" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Allocation" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "PaymentAdjustment" ADD CONSTRAINT "PaymentAdjustment_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "PaymentAdjustment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentAdjustment" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PaymentAdjustment" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "Operation" ADD CONSTRAINT "Operation_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Operation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Operation" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Operation" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_companyId_fk" FOREIGN KEY ("tenantId","companyId") REFERENCES "Customer"("tenantId","id");
ALTER TABLE "Job" ADD CONSTRAINT "Job_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId","id");
ALTER TABLE "Job" ADD CONSTRAINT "Job_customerId_fk" FOREIGN KEY ("tenantId","customerId") REFERENCES "Customer"("tenantId","id");
ALTER TABLE "Job" ADD CONSTRAINT "Job_applicantId_fk" FOREIGN KEY ("tenantId","applicantId") REFERENCES "Customer"("tenantId","id");
ALTER TABLE "Job" ADD CONSTRAINT "Job_serviceId_fk" FOREIGN KEY ("tenantId","serviceId") REFERENCES "Service"("tenantId","id");
ALTER TABLE "Job" ADD CONSTRAINT "Job_billId_fk" FOREIGN KEY ("tenantId","billId") REFERENCES "Bill"("tenantId","id");
ALTER TABLE "Job" ADD CONSTRAINT "Job_assigneeId_fk" FOREIGN KEY ("tenantId","assigneeId") REFERENCES "Membership"("tenantId","userId");
ALTER TABLE "JobEvent" ADD CONSTRAINT "JobEvent_jobId_fk" FOREIGN KEY ("tenantId","jobId") REFERENCES "Job"("tenantId","id");
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_customerId_fk" FOREIGN KEY ("tenantId","customerId") REFERENCES "Customer"("tenantId","id");
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_jobId_fk" FOREIGN KEY ("tenantId","jobId") REFERENCES "Job"("tenantId","id");
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId","id");
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_customerId_fk" FOREIGN KEY ("tenantId","customerId") REFERENCES "Customer"("tenantId","id");
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_parentId_fk" FOREIGN KEY ("tenantId","parentId") REFERENCES "Bill"("tenantId","id");
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_sourceQuoteId_fk" FOREIGN KEY ("tenantId","sourceQuoteId") REFERENCES "Bill"("tenantId","id");
ALTER TABLE "DocumentSequence" ADD CONSTRAINT "DocumentSequence_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId","id");
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId","id");
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_customerId_fk" FOREIGN KEY ("tenantId","customerId") REFERENCES "Customer"("tenantId","id");
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_receiptId_fk" FOREIGN KEY ("tenantId","receiptId") REFERENCES "Receipt"("tenantId","id");
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_invoiceId_fk" FOREIGN KEY ("tenantId","invoiceId") REFERENCES "Bill"("tenantId","id");
ALTER TABLE "PaymentAdjustment" ADD CONSTRAINT "PaymentAdjustment_receiptId_fk" FOREIGN KEY ("tenantId","receiptId") REFERENCES "Receipt"("tenantId","id");

ALTER TABLE "Bill" ADD CONSTRAINT bill_nonnegative CHECK (subtotal>=0 AND discount>=0 AND tax>=0 AND total>=0);
ALTER TABLE "Receipt" ADD CONSTRAINT receipt_positive CHECK (amount>0);
ALTER TABLE "PaymentAdjustment" ADD CONSTRAINT adjustment_positive CHECK (amount>0);
ALTER TABLE "DocumentSequence" ADD CONSTRAINT sequence_positive CHECK ("nextValue">0);
CREATE FUNCTION protect_financial_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolsuper) THEN
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 IF TG_TABLE_NAME='Bill' AND OLD.status='draft' THEN
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 IF TG_TABLE_NAME='Bill' AND TG_OP='UPDATE' AND OLD.kind='quote'
 AND NEW.status IN ('issued','accepted','rejected','expired','cancelled','superseded')
 AND (to_jsonb(NEW)-'status'-'updatedAt')=(to_jsonb(OLD)-'status'-'updatedAt') THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Issued documents and payment ledger records are immutable';
END $$;
CREATE TRIGGER immutable_financial_record BEFORE UPDATE OR DELETE ON "Bill" FOR EACH ROW EXECUTE FUNCTION protect_financial_record();
CREATE TRIGGER immutable_financial_record BEFORE UPDATE OR DELETE ON "Receipt" FOR EACH ROW EXECUTE FUNCTION protect_financial_record();
CREATE TRIGGER immutable_financial_record BEFORE UPDATE OR DELETE ON "Allocation" FOR EACH ROW EXECUTE FUNCTION protect_financial_record();
CREATE TRIGGER immutable_financial_record BEFORE UPDATE OR DELETE ON "PaymentAdjustment" FOR EACH ROW EXECUTE FUNCTION protect_financial_record();

CREATE FUNCTION verify_allocation_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Receipt" r JOIN "Bill" b ON b."tenantId"=r."tenantId" AND b."branchId"=r."branchId" AND b."customerId"=r."customerId" WHERE r.id=NEW."receiptId" AND b.id=NEW."invoiceId" AND r."tenantId"=NEW."tenantId" AND b.kind='invoice' AND b.status='issued') THEN RAISE EXCEPTION 'Allocation must match an issued invoice customer and branch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER allocation_scope BEFORE INSERT ON "Allocation" FOR EACH ROW EXECUTE FUNCTION verify_allocation_scope();
UPDATE "Role" SET permissions=ARRAY(SELECT DISTINCT unnest(permissions||ARRAY['customers.edit','services.view','services.manage','documents.upload','jobs.assign','quotes.view','payments.view','payments.reverse'])) WHERE name='Owner';
UPDATE "Role" SET permissions=ARRAY(SELECT DISTINCT unnest(permissions||ARRAY['customers.edit','services.view','documents.upload','jobs.assign','quotes.view','payments.view'])) WHERE name='Branch manager';
UPDATE "Role" SET permissions=ARRAY(SELECT DISTINCT unnest(permissions||ARRAY['services.view','quotes.view','payments.view','payments.reverse'])) WHERE name='Accountant';
UPDATE "Role" SET permissions=ARRAY(SELECT DISTINCT unnest(permissions||ARRAY['services.view','payments.view'])) WHERE name='Cashier';
UPDATE "Role" SET permissions=ARRAY(SELECT DISTINCT unnest(permissions||ARRAY['customers.edit','services.view','documents.upload','quotes.view'])) WHERE name='Typing staff';
UPDATE "Role" SET permissions=ARRAY(SELECT DISTINCT unnest(permissions||ARRAY['services.view','quotes.view','payments.view','jobs.assign'])) WHERE name='Auditor';
