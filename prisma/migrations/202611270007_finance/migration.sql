-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "taxNumber" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseCategory" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "jobId" TEXT,
    "createdBy" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "net" DECIMAL(14,2) NOT NULL,
    "tax" DECIMAL(14,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "billDate" TEXT NOT NULL,
    "dueDate" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "snapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseFile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpensePayment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "date" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "reversedId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpensePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseCredit" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "net" DECIMAL(14,2) NOT NULL,
    "tax" DECIMAL(14,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "date" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseCredit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MoneyAccount" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "MoneyAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MoneyEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "shiftId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "date" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MoneyEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MoneyTransfer" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "date" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "reversedId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MoneyTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashShift" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "cashierId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "opening" DECIMAL(14,2) NOT NULL,
    "expected" DECIMAL(14,2),
    "counted" DECIMAL(14,2),
    "discrepancy" DECIMAL(14,2),
    "reason" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashShift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyClosing" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "createdBy" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyClosing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Approval" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'submitted',
    "reviewedBy" TEXT,
    "reason" TEXT NOT NULL DEFAULT '',
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "Approval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_tenantId_id_key" ON "Supplier"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_tenantId_name_key" ON "Supplier"("tenantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_tenantId_id_key" ON "ExpenseCategory"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_tenantId_name_key" ON "ExpenseCategory"("tenantId", "name");

-- CreateIndex
CREATE INDEX "Expense_tenantId_branchId_status_idx" ON "Expense"("tenantId", "branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_tenantId_id_key" ON "Expense"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_tenantId_branchId_supplierId_reference_key" ON "Expense"("tenantId", "branchId", "supplierId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_tenantId_number_key" ON "Expense"("tenantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseFile_storageKey_key" ON "ExpenseFile"("storageKey");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseFile_tenantId_id_key" ON "ExpenseFile"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExpensePayment_reversedId_key" ON "ExpensePayment"("reversedId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpensePayment_tenantId_id_key" ON "ExpensePayment"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExpensePayment_tenantId_branchId_reference_key" ON "ExpensePayment"("tenantId", "branchId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCredit_tenantId_id_key" ON "ExpenseCredit"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MoneyAccount_tenantId_id_key" ON "MoneyAccount"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MoneyAccount_tenantId_branchId_name_key" ON "MoneyAccount"("tenantId", "branchId", "name");

-- CreateIndex
CREATE INDEX "MoneyEntry_tenantId_branchId_date_idx" ON "MoneyEntry"("tenantId", "branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "MoneyEntry_tenantId_id_key" ON "MoneyEntry"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MoneyEntry_tenantId_sourceType_sourceId_accountId_key" ON "MoneyEntry"("tenantId", "sourceType", "sourceId", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "MoneyTransfer_reversedId_key" ON "MoneyTransfer"("reversedId");

-- CreateIndex
CREATE UNIQUE INDEX "MoneyTransfer_tenantId_id_key" ON "MoneyTransfer"("tenantId", "id");

-- CreateIndex
CREATE INDEX "CashShift_tenantId_branchId_date_idx" ON "CashShift"("tenantId", "branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "CashShift_tenantId_id_key" ON "CashShift"("tenantId", "id");

-- CreateIndex
CREATE INDEX "DailyClosing_tenantId_branchId_date_idx" ON "DailyClosing"("tenantId", "branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "DailyClosing_tenantId_id_key" ON "DailyClosing"("tenantId", "id");

-- CreateIndex
CREATE INDEX "Approval_tenantId_branchId_status_idx" ON "Approval"("tenantId", "branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Approval_tenantId_id_key" ON "Approval"("tenantId", "id");


ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Supplier" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Supplier" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Supplier" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "ExpenseCategory" ADD CONSTRAINT "ExpenseCategory_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "ExpenseCategory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExpenseCategory" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ExpenseCategory" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "Expense" ADD CONSTRAINT "Expense_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Expense" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Expense" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Expense" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "ExpenseFile" ADD CONSTRAINT "ExpenseFile_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "ExpenseFile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExpenseFile" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ExpenseFile" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "ExpensePayment" ADD CONSTRAINT "ExpensePayment_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "ExpensePayment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExpensePayment" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ExpensePayment" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "ExpenseCredit" ADD CONSTRAINT "ExpenseCredit_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "ExpenseCredit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExpenseCredit" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ExpenseCredit" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "MoneyAccount" ADD CONSTRAINT "MoneyAccount_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "MoneyAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MoneyAccount" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "MoneyAccount" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "MoneyEntry" ADD CONSTRAINT "MoneyEntry_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "MoneyEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MoneyEntry" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "MoneyEntry" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "MoneyTransfer" ADD CONSTRAINT "MoneyTransfer_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "MoneyTransfer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MoneyTransfer" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "MoneyTransfer" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "CashShift" ADD CONSTRAINT "CashShift_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "CashShift" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CashShift" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CashShift" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "DailyClosing" ADD CONSTRAINT "DailyClosing_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "DailyClosing" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DailyClosing" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "DailyClosing" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');

ALTER TABLE "Approval" ADD CONSTRAINT "Approval_tenant_fk" FOREIGN KEY ("tenantId") REFERENCES "Tenant"(id);
ALTER TABLE "Approval" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Approval" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Approval" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId",id);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_supplierId_fk" FOREIGN KEY ("tenantId","supplierId") REFERENCES "Supplier"("tenantId",id);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_categoryId_fk" FOREIGN KEY ("tenantId","categoryId") REFERENCES "ExpenseCategory"("tenantId",id);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_jobId_fk" FOREIGN KEY ("tenantId","jobId") REFERENCES "Job"("tenantId",id);
ALTER TABLE "ExpenseFile" ADD CONSTRAINT "ExpenseFile_expenseId_fk" FOREIGN KEY ("tenantId","expenseId") REFERENCES "Expense"("tenantId",id);
ALTER TABLE "ExpensePayment" ADD CONSTRAINT "ExpensePayment_expenseId_fk" FOREIGN KEY ("tenantId","expenseId") REFERENCES "Expense"("tenantId",id);
ALTER TABLE "ExpensePayment" ADD CONSTRAINT "ExpensePayment_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId",id);
ALTER TABLE "ExpensePayment" ADD CONSTRAINT "ExpensePayment_accountId_fk" FOREIGN KEY ("tenantId","accountId") REFERENCES "MoneyAccount"("tenantId",id);
ALTER TABLE "ExpensePayment" ADD CONSTRAINT "ExpensePayment_reversedId_fk" FOREIGN KEY ("tenantId","reversedId") REFERENCES "ExpensePayment"("tenantId",id);
ALTER TABLE "ExpenseCredit" ADD CONSTRAINT "ExpenseCredit_expenseId_fk" FOREIGN KEY ("tenantId","expenseId") REFERENCES "Expense"("tenantId",id);
ALTER TABLE "ExpenseCredit" ADD CONSTRAINT "ExpenseCredit_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId",id);
ALTER TABLE "MoneyAccount" ADD CONSTRAINT "MoneyAccount_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId",id);
ALTER TABLE "MoneyEntry" ADD CONSTRAINT "MoneyEntry_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId",id);
ALTER TABLE "MoneyEntry" ADD CONSTRAINT "MoneyEntry_accountId_fk" FOREIGN KEY ("tenantId","accountId") REFERENCES "MoneyAccount"("tenantId",id);
ALTER TABLE "MoneyEntry" ADD CONSTRAINT "MoneyEntry_shiftId_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "CashShift"("tenantId",id);
ALTER TABLE "MoneyTransfer" ADD CONSTRAINT "MoneyTransfer_fromId_fk" FOREIGN KEY ("tenantId","fromId") REFERENCES "MoneyAccount"("tenantId",id);
ALTER TABLE "MoneyTransfer" ADD CONSTRAINT "MoneyTransfer_toId_fk" FOREIGN KEY ("tenantId","toId") REFERENCES "MoneyAccount"("tenantId",id);
ALTER TABLE "MoneyTransfer" ADD CONSTRAINT "MoneyTransfer_reversedId_fk" FOREIGN KEY ("tenantId","reversedId") REFERENCES "MoneyTransfer"("tenantId",id);
ALTER TABLE "CashShift" ADD CONSTRAINT "CashShift_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId",id);
ALTER TABLE "CashShift" ADD CONSTRAINT "CashShift_accountId_fk" FOREIGN KEY ("tenantId","accountId") REFERENCES "MoneyAccount"("tenantId",id);
ALTER TABLE "DailyClosing" ADD CONSTRAINT "DailyClosing_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId",id);
ALTER TABLE "Approval" ADD CONSTRAINT "Approval_branchId_fk" FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId",id);
CREATE TRIGGER immutable_financial_record BEFORE UPDATE OR DELETE ON "MoneyEntry" FOR EACH ROW EXECUTE FUNCTION protect_financial_record();
CREATE TRIGGER immutable_financial_record BEFORE UPDATE OR DELETE ON "MoneyTransfer" FOR EACH ROW EXECUTE FUNCTION protect_financial_record();
CREATE TRIGGER immutable_financial_record BEFORE UPDATE OR DELETE ON "ExpensePayment" FOR EACH ROW EXECUTE FUNCTION protect_financial_record();
CREATE TRIGGER immutable_financial_record BEFORE UPDATE OR DELETE ON "ExpenseCredit" FOR EACH ROW EXECUTE FUNCTION protect_financial_record();

CREATE TRIGGER expense_storage_usage AFTER INSERT OR UPDATE OR DELETE ON "ExpenseFile" FOR EACH ROW EXECUTE FUNCTION account_asset_storage();
CREATE UNIQUE INDEX one_active_shift ON "CashShift" ("tenantId","accountId") WHERE status IN ('open','submitted','rejected');
CREATE UNIQUE INDEX one_active_closing ON "DailyClosing" ("tenantId","branchId",date) WHERE status IN ('submitted','approved');
CREATE UNIQUE INDEX one_pending_approval ON "Approval" ("tenantId",kind,"targetId") WHERE status='submitted';
ALTER TABLE "Expense" ADD CONSTRAINT expense_amounts CHECK (net>=0 AND tax>=0 AND total=net+tax AND total>0);
ALTER TABLE "ExpenseCredit" ADD CONSTRAINT expense_credit_amounts CHECK (net>=0 AND tax>=0 AND total=net+tax AND total>0);
ALTER TABLE "MoneyTransfer" ADD CONSTRAINT transfer_positive CHECK (amount>0 AND "fromId"<>"toId");
ALTER TABLE "MoneyAccount" ADD CONSTRAINT account_kind CHECK (kind IN ('cash','bank','card'));
CREATE FUNCTION protect_expense() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolsuper) THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 IF TG_OP='UPDATE' AND OLD.status IN ('draft','rejected') THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND (to_jsonb(OLD)-'status'-'snapshot')=(to_jsonb(NEW)-'status'-'snapshot') AND OLD.status='submitted' AND NEW.status IN ('approved','rejected') THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Submitted or approved expenses are immutable';
END $$;
CREATE TRIGGER expense_immutable BEFORE UPDATE OR DELETE ON "Expense" FOR EACH ROW EXECUTE FUNCTION protect_expense();
CREATE FUNCTION check_financial_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "DailyClosing" WHERE "tenantId"=NEW."tenantId" AND "branchId"=NEW."branchId" AND status IN ('submitted','approved') AND date>=NEW.date) THEN RAISE EXCEPTION 'Financial period is locked'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER entry_period_lock BEFORE INSERT ON "MoneyEntry" FOR EACH ROW EXECUTE FUNCTION check_financial_period();
CREATE TRIGGER expense_payment_period_lock BEFORE INSERT ON "ExpensePayment" FOR EACH ROW EXECUTE FUNCTION check_financial_period();
CREATE TRIGGER expense_credit_period_lock BEFORE INSERT ON "ExpenseCredit" FOR EACH ROW EXECUTE FUNCTION check_financial_period();
-- Existing receipts become movements in explicitly named migrated accounts.
INSERT INTO "MoneyAccount" (id,"tenantId","branchId",name,kind)
 SELECT 'legacy-'||md5(r."tenantId"||r."branchId"||r.method),r."tenantId",r."branchId",'Default '||r.method,r.method FROM "Receipt" r GROUP BY r."tenantId",r."branchId",r.method;
INSERT INTO "MoneyEntry" (id,"tenantId","branchId","accountId",amount,date,"sourceType","sourceId",reason,"createdBy")
 SELECT 'legacy-r-'||r.id,r."tenantId",r."branchId",'legacy-'||md5(r."tenantId"||r."branchId"||r.method),r.amount,to_char(r."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD'),'receipt',r.id,'Migrated receipt '||r.number,'migration' FROM "Receipt" r;
INSERT INTO "MoneyEntry" (id,"tenantId","branchId","accountId",amount,date,"sourceType","sourceId",reason,"createdBy")
 SELECT 'legacy-a-'||a.id,a."tenantId",r."branchId",'legacy-'||md5(r."tenantId"||r."branchId"||r.method),-a.amount,to_char(a."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dubai','YYYY-MM-DD'),'adjustment',a.id,'Migrated '||a.kind,'migration' FROM "PaymentAdjustment" a JOIN "Receipt" r ON r.id=a."receiptId";
