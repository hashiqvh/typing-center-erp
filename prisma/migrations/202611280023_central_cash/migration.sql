ALTER TABLE "MoneyAccount" ADD COLUMN central BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "operatorIds" TEXT[] NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX one_central_petty_cash ON "MoneyAccount"("tenantId") WHERE central=true;
ALTER TABLE "MoneyAccount" ADD CHECK(NOT central OR kind='cash');
ALTER TABLE "Expense" ADD COLUMN "centralAccountId" TEXT;
ALTER TABLE "Expense" ADD FOREIGN KEY("tenantId","centralAccountId") REFERENCES "MoneyAccount"("tenantId",id);
CREATE OR REPLACE FUNCTION verify_money_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='ExpensePayment' THEN
  IF NOT EXISTS(SELECT 1 FROM "Expense" e JOIN "MoneyAccount" a ON a."tenantId"=e."tenantId" WHERE e."tenantId"=NEW."tenantId" AND e.id=NEW."expenseId" AND e."branchId"=NEW."branchId" AND e.status='approved' AND a.id=NEW."accountId" AND (a."branchId"=NEW."branchId" OR (a.central AND e."centralAccountId"=a.id))) THEN RAISE EXCEPTION 'Expense account or approval mismatch'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM "MoneyAccount" WHERE "tenantId"=NEW."tenantId" AND id=NEW."accountId" AND "branchId"=NEW."branchId") THEN RAISE EXCEPTION 'Account branch mismatch'; END IF;
 END IF;
 IF TG_TABLE_NAME='MoneyEntry' THEN
 IF NEW."shiftId" IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM "CashShift" WHERE "tenantId"=NEW."tenantId" AND id=NEW."shiftId" AND "accountId"=NEW."accountId" AND date=NEW.date AND status='open') THEN RAISE EXCEPTION 'Cash shift mismatch'; END IF;
 END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TABLE "CreditTransfer" (id TEXT PRIMARY KEY,"tenantId" TEXT NOT NULL,"receiptId" TEXT NOT NULL,"invoiceId" TEXT NOT NULL,amount DECIMAL(14,2) NOT NULL CHECK(amount>0),reason TEXT NOT NULL,"createdBy" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("tenantId",id),FOREIGN KEY("tenantId","receiptId") REFERENCES "Receipt"("tenantId",id),FOREIGN KEY("tenantId","invoiceId") REFERENCES "Bill"("tenantId",id));
CREATE INDEX credit_transfer_lookup ON "CreditTransfer"("tenantId","receiptId","invoiceId");
ALTER TABLE "CreditTransfer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CreditTransfer" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CreditTransfer" USING ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false') WITH CHECK ("tenantId"=current_setting('app.tenant_id',true) AND current_setting('app.platform',true)='false');
CREATE TRIGGER immutable_financial_record BEFORE UPDATE OR DELETE ON "CreditTransfer" FOR EACH ROW EXECUTE FUNCTION protect_financial_record();
CREATE OR REPLACE FUNCTION verify_allocation_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Receipt" r JOIN "Bill" b ON b."tenantId"=r."tenantId" AND b."customerId"=r."customerId" WHERE r.id=NEW."receiptId" AND b.id=NEW."invoiceId" AND r."tenantId"=NEW."tenantId" AND b.kind='invoice' AND b.status='issued' AND (b."branchId"=r."branchId" OR (SELECT COALESCE(sum(amount),0) FROM "CreditTransfer" WHERE "tenantId"=NEW."tenantId" AND "receiptId"=r.id AND "invoiceId"=b.id)>=(SELECT COALESCE(sum(amount),0) FROM "Allocation" WHERE "tenantId"=NEW."tenantId" AND "receiptId"=r.id AND "invoiceId"=b.id)+NEW.amount)) THEN RAISE EXCEPTION 'Allocation must match customer, branch or authorized credit transfer'; END IF;
 RETURN NEW;
END $$;
