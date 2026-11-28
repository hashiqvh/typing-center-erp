ALTER TABLE "Service" ADD COLUMN location TEXT NOT NULL DEFAULT '';
DROP INDEX "Service_tenantId_name_key";
CREATE UNIQUE INDEX "Service_tenantId_name_location_key" ON "Service"("tenantId",name,location);
ALTER TABLE "Service" ADD CONSTRAINT service_location_valid CHECK (location IN ('','Abu Dhabi','Dubai','Sharjah','Ajman','Umm Al Quwain','Ras Al Khaimah','Fujairah'));
