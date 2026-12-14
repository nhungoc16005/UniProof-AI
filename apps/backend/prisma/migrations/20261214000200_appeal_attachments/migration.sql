BEGIN;
CREATE TABLE "AppealAttachment" (
  "id" TEXT PRIMARY KEY,
  "appealId" TEXT NOT NULL REFERENCES "Appeal"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "mime" TEXT NOT NULL CHECK ("mime" IN ('image/png','image/jpeg','application/pdf')),
  "size" INTEGER NOT NULL CHECK ("size" BETWEEN 1 AND 8388608),
  "bytes" BYTEA NOT NULL CHECK (octet_length("bytes") = "size")
);
CREATE INDEX "AppealAttachment_appealId_idx" ON "AppealAttachment"("appealId");
COMMIT;
