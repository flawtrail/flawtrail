-- Agents can write in the report. What a section said before is kept, people see who
-- changed it, and nobody delivers it without knowing.
BEGIN;

CREATE TABLE "ReportSectionVersion" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "createdById" TEXT,
    "via" TEXT NOT NULL DEFAULT '',
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportSectionVersion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReportSectionVersion_sectionId_number_key" ON "ReportSectionVersion"("sectionId", "number");

ALTER TABLE "ReportSectionVersion" ADD CONSTRAINT "ReportSectionVersion_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "ReportSection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
