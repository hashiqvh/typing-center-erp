CREATE FUNCTION protect_finance_workflow() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolsuper) THEN IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END IF;
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Financial workflow history cannot be deleted'; END IF;
 IF TG_TABLE_NAME='Approval' AND OLD.status='submitted' AND NEW.status IN ('approved','rejected') AND (to_jsonb(OLD)-'status'-'reviewedBy'-'reviewedAt'-'reason'-'result')=(to_jsonb(NEW)-'status'-'reviewedBy'-'reviewedAt'-'reason'-'result') THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='DailyClosing' AND ((OLD.status='submitted' AND NEW.status IN ('approved','rejected')) OR (OLD.status='approved' AND NEW.status='reopened')) AND (to_jsonb(OLD)-'status'-'reason')=(to_jsonb(NEW)-'status'-'reason') THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='CashShift' AND ((OLD.status IN ('open','rejected') AND NEW.status='submitted') OR (OLD.status='submitted' AND NEW.status IN ('approved','rejected'))) AND (to_jsonb(OLD)-'status'-'expected'-'counted'-'discrepancy'-'reason')=(to_jsonb(NEW)-'status'-'expected'-'counted'-'discrepancy'-'reason') THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Financial workflow snapshot is immutable';
END $$;
CREATE TRIGGER approval_immutable BEFORE UPDATE OR DELETE ON "Approval" FOR EACH ROW EXECUTE FUNCTION protect_finance_workflow();
CREATE TRIGGER closing_immutable BEFORE UPDATE OR DELETE ON "DailyClosing" FOR EACH ROW EXECUTE FUNCTION protect_finance_workflow();
CREATE TRIGGER shift_immutable BEFORE UPDATE OR DELETE ON "CashShift" FOR EACH ROW EXECUTE FUNCTION protect_finance_workflow();
CREATE FUNCTION verify_money_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "MoneyAccount" WHERE "tenantId"=NEW."tenantId" AND id=NEW."accountId" AND "branchId"=NEW."branchId") THEN RAISE EXCEPTION 'Account branch mismatch'; END IF;
 IF TG_TABLE_NAME='ExpensePayment' THEN
  IF NOT EXISTS(SELECT 1 FROM "Expense" WHERE "tenantId"=NEW."tenantId" AND id=NEW."expenseId" AND "branchId"=NEW."branchId" AND status='approved') THEN RAISE EXCEPTION 'Expense branch or approval mismatch'; END IF;
 END IF;
 IF TG_TABLE_NAME='MoneyEntry' AND NEW."shiftId" IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM "CashShift" WHERE "tenantId"=NEW."tenantId" AND id=NEW."shiftId" AND "accountId"=NEW."accountId" AND date=NEW.date AND status='open') THEN RAISE EXCEPTION 'Cash shift mismatch'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER entry_scope BEFORE INSERT ON "MoneyEntry" FOR EACH ROW EXECUTE FUNCTION verify_money_scope();
CREATE TRIGGER supplier_payment_scope BEFORE INSERT ON "ExpensePayment" FOR EACH ROW EXECUTE FUNCTION verify_money_scope();
CREATE TRIGGER cash_shift_scope BEFORE INSERT ON "CashShift" FOR EACH ROW EXECUTE FUNCTION verify_money_scope();
