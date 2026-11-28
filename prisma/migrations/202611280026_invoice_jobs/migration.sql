ALTER TABLE "Job" ADD COLUMN "parentJobId" TEXT, ADD COLUMN items JSONB NOT NULL DEFAULT '[]', ADD COLUMN "applicantInfo" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Job" ALTER COLUMN "serviceId" DROP NOT NULL;
ALTER TABLE "Job" ADD FOREIGN KEY("tenantId","parentJobId") REFERENCES "Job"("tenantId",id);
-- Preserve every historical record and its references under one invoice job.
WITH roots AS (SELECT id, first_value(id) OVER (PARTITION BY "tenantId","billId" ORDER BY "createdAt",id) root FROM "Job" WHERE "billId" IS NOT NULL)
UPDATE "Job" j SET "parentJobId"=r.root FROM roots r WHERE j.id=r.id AND r.id<>r.root;
CREATE UNIQUE INDEX job_one_invoice ON "Job"("tenantId","billId") WHERE "billId" IS NOT NULL AND "parentJobId" IS NULL;
UPDATE "Job" j SET items=(SELECT coalesce(jsonb_agg(jsonb_build_object('key',x.ordinality::text,'name',x.line->>'description','serviceId',x.line->>'serviceId','quantity',x.line->>'quantity','documents',coalesce(to_jsonb(s.checklist),'[]'::jsonb)) ORDER BY x.ordinality),'[]') FROM "Bill" b CROSS JOIN LATERAL jsonb_array_elements(b.lines) WITH ORDINALITY x(line,ordinality) LEFT JOIN "Service" s ON s.id=x.line->>'serviceId' AND s."tenantId"=b."tenantId" WHERE b.id=j."billId" AND b."tenantId"=j."tenantId") WHERE j."billId" IS NOT NULL AND j."parentJobId" IS NULL;
ALTER TABLE "Asset" ADD COLUMN "serviceKey" TEXT NOT NULL DEFAULT '', ADD COLUMN requirement TEXT NOT NULL DEFAULT '';
ALTER TABLE "Notification" ADD COLUMN channel TEXT NOT NULL DEFAULT 'email', ADD COLUMN "deliveredAt" TIMESTAMP(3);
