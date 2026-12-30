BEGIN;
-- Lô hoạt động toàn trường không thuộc một Khoa đại diện.
ALTER TABLE "ImportBatch" ALTER COLUMN "facultyId" DROP NOT NULL;
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_school_activity_only"
  CHECK ("facultyId" IS NOT NULL OR "type" = 'ACTIVITY');
COMMIT;
