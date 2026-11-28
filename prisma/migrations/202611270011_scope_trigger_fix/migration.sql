CREATE OR REPLACE FUNCTION verify_money_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "MoneyAccount" WHERE "tenantId"=NEW."tenantId" AND id=NEW."accountId" AND "branchId"=NEW."branchId") THEN RAISE EXCEPTION 'Account branch mismatch'; END IF;
 IF TG_TABLE_NAME='ExpensePayment' THEN
  IF NOT EXISTS(SELECT 1 FROM "Expense" WHERE "tenantId"=NEW."tenantId" AND id=NEW."expenseId" AND "branchId"=NEW."branchId" AND status='approved') THEN RAISE EXCEPTION 'Expense branch or approval mismatch'; END IF;
 END IF;
 IF TG_TABLE_NAME='MoneyEntry' THEN
 IF NEW."shiftId" IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM "CashShift" WHERE "tenantId"=NEW."tenantId" AND id=NEW."shiftId" AND "accountId"=NEW."accountId" AND date=NEW.date AND status='open') THEN RAISE EXCEPTION 'Cash shift mismatch'; END IF;
 END IF;
 END IF;
 RETURN NEW;
END $$;
