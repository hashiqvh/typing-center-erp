ALTER TABLE "Tenant" ALTER COLUMN color SET DEFAULT '#34363a';
UPDATE "Tenant" SET color='#34363a' WHERE lower(color)='#0f766e';
