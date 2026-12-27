-- The language Flawtrail itself is in. Everybody chooses one for themselves, and until
-- then has that of the organisation (null). "locale" was there but nothing used it.
BEGIN;

ALTER TABLE "User" ALTER COLUMN "locale" DROP NOT NULL, ALTER COLUMN "locale" DROP DEFAULT;
UPDATE "User" SET "locale" = NULL;
ALTER TABLE "OrgSettings" ADD COLUMN "appLanguage" TEXT NOT NULL DEFAULT 'en';

COMMIT;
