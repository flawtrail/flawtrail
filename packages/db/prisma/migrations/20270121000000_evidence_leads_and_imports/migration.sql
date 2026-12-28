-- What an agent added stays its own to correct, the journal has leads, and an
-- import's record in the journal knows its import.
BEGIN;

ALTER TABLE "Evidence" ADD COLUMN "tokenId" TEXT;

ALTER TABLE "EngagementNote" ADD COLUMN "doneAt" TIMESTAMP(3);
ALTER TABLE "EngagementNote" ADD COLUMN "outcome" TEXT NOT NULL DEFAULT '';
ALTER TABLE "EngagementNote" ADD COLUMN "importId" TEXT;
CREATE UNIQUE INDEX "EngagementNote_importId_key" ON "EngagementNote"("importId");
ALTER TABLE "EngagementNote" ADD CONSTRAINT "EngagementNote_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Both were written in one go, so the record of an import is the one that names its file within a few seconds of it.
UPDATE "EngagementNote" n
SET "importId" = m.batch
FROM (
  SELECT DISTINCT ON (note) note, batch
  FROM (
    SELECT DISTINCT ON (b.id) b.id AS batch, n.id AS note, abs(extract(epoch FROM n."createdAt" - b."createdAt")) AS apart
    FROM "ImportBatch" b
    JOIN "EngagementNote" n
      ON n."engagementId" = b."engagementId" AND n.kind = 'import' AND n."authorId" IS NOT DISTINCT FROM b."createdById"
      AND starts_with(n.body, 'Imported ' || coalesce(nullif(b."fileName", ''), 'issues') || ' from ')
      AND n."createdAt" BETWEEN b."createdAt" - interval '5 seconds' AND b."createdAt" + interval '5 seconds'
    ORDER BY b.id, apart, n.id
  ) near
  ORDER BY note, apart, batch
) m
WHERE n.id = m.note;

COMMIT;
