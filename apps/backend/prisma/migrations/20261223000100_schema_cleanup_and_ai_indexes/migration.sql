-- Phase 2: Schema cleanup, Activity FK/indexes, EvidenceFile hashes, and pgvector removal

-- 1. Drop dead Regulation / RAG foreign keys and tables
ALTER TABLE "Criterion" DROP CONSTRAINT IF EXISTS "Criterion_regulationDocumentId_fkey";
ALTER TABLE "Criterion" DROP COLUMN IF EXISTS "regulationDocumentId";

ALTER TABLE "RegulationChunk" DROP CONSTRAINT IF EXISTS "RegulationChunk_regulationDocumentId_fkey";
DROP TABLE IF EXISTS "RegulationChunk";

ALTER TABLE "RegulationDocument" DROP CONSTRAINT IF EXISTS "RegulationDocument_uploadedById_fkey";
DROP TABLE IF EXISTS "RegulationDocument";
DROP TYPE IF EXISTS "DocumentStatus";

DROP EXTENSION IF EXISTS vector;

-- 2. Drop dead class-assessment columns on CriterionAssessment
ALTER TABLE "CriterionAssessment" DROP CONSTRAINT IF EXISTS "CriterionAssessment_classEvaluatorId_fkey";
ALTER TABLE "CriterionAssessment" DROP COLUMN IF EXISTS "classScore";
ALTER TABLE "CriterionAssessment" DROP COLUMN IF EXISTS "classNote";
ALTER TABLE "CriterionAssessment" DROP COLUMN IF EXISTS "classEvaluatorId";

-- 3. Drop unused AI/OCR columns
ALTER TABLE "OcrResult" DROP COLUMN IF EXISTS "locationExtracted";
ALTER TABLE "OcrResult" DROP COLUMN IF EXISTS "reviewedByHuman";
ALTER TABLE "AnomalyFlag" DROP COLUMN IF EXISTS "resolvedByHuman";
ALTER TABLE "AiSuggestion" DROP COLUMN IF EXISTS "suggestedRole";

-- 4. Fix Evidence default status to DRAFT
ALTER TABLE "Evidence" ALTER COLUMN "status" SET DEFAULT 'DRAFT';

-- 5. Add indexed hash columns to EvidenceFile for O(1) duplicate detection
ALTER TABLE "EvidenceFile" ADD COLUMN IF NOT EXISTS "sha256" TEXT;
ALTER TABLE "EvidenceFile" ADD COLUMN IF NOT EXISTS "pHash" TEXT;
CREATE INDEX IF NOT EXISTS "EvidenceFile_sha256_idx" ON "EvidenceFile"("sha256");

-- 6. Clean up any orphaned Activity references before adding foreign keys
UPDATE "Activity" SET "termId" = NULL
WHERE "termId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Term" t WHERE t."id" = "Activity"."termId");

UPDATE "Activity" SET "facultyId" = NULL
WHERE "facultyId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Faculty" f WHERE f."id" = "Activity"."facultyId");

UPDATE "Activity" SET "criterionId" = NULL
WHERE "criterionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Criterion" c WHERE c."id" = "Activity"."criterionId");

UPDATE "Activity" SET "createdById" = NULL
WHERE "createdById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = "Activity"."createdById");

-- Add Activity indexes and foreign keys
CREATE INDEX IF NOT EXISTS "Activity_termId_facultyId_idx" ON "Activity"("termId", "facultyId");
CREATE INDEX IF NOT EXISTS "Activity_termId_criterionId_idx" ON "Activity"("termId", "criterionId");

ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS "Activity_termId_fkey";
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS "Activity_facultyId_fkey";
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "Faculty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS "Activity_criterionId_fkey";
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_criterionId_fkey" FOREIGN KEY ("criterionId") REFERENCES "Criterion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS "Activity_createdById_fkey";
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
