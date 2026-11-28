ALTER TABLE "Tenant" ADD COLUMN "storageUsedBytes" BIGINT NOT NULL DEFAULT 0;
UPDATE "Tenant" t SET "storageUsedBytes"=(SELECT COALESCE(SUM(size),0) FROM "Asset" a WHERE a."tenantId"=t.id);
CREATE FUNCTION enforce_tenant_storage() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE allowance bigint;
BEGIN
 SELECT "storageMb"::bigint*1024*1024 INTO allowance FROM "Plan" WHERE id=NEW."planId";
 IF NEW."storageUsedBytes"<0 OR NEW."storageUsedBytes"+COALESCE(octet_length(NEW.logo),0)>allowance THEN RAISE EXCEPTION 'Storage quota exceeded'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tenant_storage_limit BEFORE UPDATE OR INSERT ON "Tenant" FOR EACH ROW EXECUTE FUNCTION enforce_tenant_storage();
CREATE FUNCTION account_asset_storage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN UPDATE "Tenant" SET "storageUsedBytes"="storageUsedBytes"+NEW.size WHERE id=NEW."tenantId"; RETURN NEW;
 ELSIF TG_OP='DELETE' THEN UPDATE "Tenant" SET "storageUsedBytes"="storageUsedBytes"-OLD.size WHERE id=OLD."tenantId"; RETURN OLD;
 ELSE RAISE EXCEPTION 'Document metadata is immutable'; END IF;
END $$;
CREATE TRIGGER asset_storage_usage AFTER INSERT OR UPDATE OR DELETE ON "Asset" FOR EACH ROW EXECUTE FUNCTION account_asset_storage();
