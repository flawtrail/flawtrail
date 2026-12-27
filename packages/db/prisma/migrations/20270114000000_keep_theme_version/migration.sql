-- An engagement can stay on one version of its report theme.
BEGIN;

ALTER TABLE "Engagement" ADD COLUMN "themeVersionId" TEXT;

ALTER TABLE "Engagement" ADD CONSTRAINT "Engagement_themeVersionId_fkey" FOREIGN KEY ("themeVersionId") REFERENCES "ThemeVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
