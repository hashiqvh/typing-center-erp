CREATE OR REPLACE FUNCTION protect_financial_record() RETURNS trigger LANGUAGE plpgsql AS $$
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
 IF TG_TABLE_NAME='Bill' AND TG_OP='UPDATE' AND OLD.kind='invoice' AND OLD.status='issued' AND NEW.status='cancelled'
 AND (to_jsonb(NEW)-'status'-'updatedAt')=(to_jsonb(OLD)-'status'-'updatedAt')
 AND (SELECT COALESCE(sum(total),0) FROM "Bill" WHERE "tenantId"=OLD."tenantId" AND "parentId"=OLD.id AND kind='credit' AND status='issued')=OLD.total
 AND (SELECT COALESCE(sum(amount),0) FROM "Allocation" WHERE "tenantId"=OLD."tenantId" AND "invoiceId"=OLD.id)=0
 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Issued documents and payment ledger records are immutable';
END $$;
