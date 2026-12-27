-- Passwords on the PDFs of an engagement, and delivered reports by link for
-- people without an account.
BEGIN;

ALTER TABLE "OrgSettings"
  ADD COLUMN "pdfPasswords" TEXT NOT NULL DEFAULT 'choose',
  ADD COLUMN "reportLinks" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "reportLinkDays" INTEGER NOT NULL DEFAULT 90;

ALTER TABLE "Engagement" ADD COLUMN "pdfProtected" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "PdfPassword" (
    "engagementId" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PdfPassword_pkey" PRIMARY KEY ("engagementId")
);

CREATE TABLE "ReportLink" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "opened" INTEGER NOT NULL DEFAULT 0,
    "firstOpenedAt" TIMESTAMP(3),
    "lastOpenedAt" TIMESTAMP(3),

    CONSTRAINT "ReportLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReportLink_tokenHash_key" ON "ReportLink"("tokenHash");
CREATE INDEX "ReportLink_versionId_idx" ON "ReportLink"("versionId");
CREATE INDEX "ReportLink_createdById_idx" ON "ReportLink"("createdById");

ALTER TABLE "PdfPassword" ADD CONSTRAINT "PdfPassword_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportLink" ADD CONSTRAINT "ReportLink_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ReportVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportLink" ADD CONSTRAINT "ReportLink_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Files made of a report didn't say which engagement they are of, and that
-- decides what password they get.
UPDATE "Asset" a SET "engagementId" = v."engagementId"
FROM "ReportVersion" v
WHERE v."pdfAssetId" = a.id AND a."engagementId" IS NULL;

UPDATE "Asset" a SET "engagementId" = e.id
FROM "Job" j JOIN "Engagement" e ON e.id = j.payload->>'engagementId'
WHERE j.type IN ('pdf', 'docx') AND j.result->>'assetId' = a.id AND a.kind IN ('pdf', 'docx') AND a."engagementId" IS NULL;

COMMIT;
