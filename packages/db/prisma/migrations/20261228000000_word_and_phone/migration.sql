BEGIN;

-- How to reach a colleague by phone. Everybody writes their own.
ALTER TABLE "User" ADD COLUMN "phone" TEXT NOT NULL DEFAULT '';

-- Downloading a report as Word is a permission now. Roles that write findings or
-- see to people keep it. Who only reads reports gets the PDF.
UPDATE "Role" SET "permissions" = array_append("permissions", 'reports.word')
WHERE NOT 'reports.word' = ANY("permissions")
  AND ("permissions" && ARRAY['findings.write', 'engagements.manage', 'users.manage']);

COMMIT;
