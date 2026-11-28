ALTER TABLE "Tenant" ADD COLUMN "vatEnabled" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "vatRevision" INTEGER NOT NULL DEFAULT 0;
UPDATE "Tenant" SET "vatEnabled" = (length(trim("taxNumber")) > 0);
ALTER TABLE "Bill" ADD COLUMN "vatEnabled" BOOLEAN, ADD COLUMN "vatRevision" INTEGER;
ALTER TABLE "Applicant" ADD COLUMN "phone" TEXT NOT NULL DEFAULT '', ADD COLUMN "details" TEXT NOT NULL DEFAULT '';
