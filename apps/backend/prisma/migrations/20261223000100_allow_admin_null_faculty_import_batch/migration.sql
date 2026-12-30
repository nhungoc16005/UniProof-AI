
BEGIN;
-- Cho phép Admin CTSV tạo lô ImportBatch cấp Trường (facultyId IS NULL) cho cả ACADEMIC và CLUB_LEADERSHIP.
ALTER TABLE "ImportBatch" DROP CONSTRAINT IF EXISTS "ImportBatch_school_activity_only";
COMMIT;
