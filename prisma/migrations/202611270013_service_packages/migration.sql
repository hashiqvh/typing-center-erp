ALTER TABLE "Service" ADD COLUMN kind TEXT NOT NULL DEFAULT 'single', ADD COLUMN "packageItems" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "Service" ADD CONSTRAINT service_kind CHECK (kind IN ('single','package'));
ALTER TABLE "Service" ADD CONSTRAINT service_package_items CHECK (jsonb_typeof("packageItems") = 'array' AND ((kind = 'single' AND jsonb_array_length("packageItems") = 0) OR (kind = 'package' AND jsonb_array_length("packageItems") BETWEEN 1 AND 30)));
