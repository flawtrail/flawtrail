-- A key can open all that its owner can write in, and people can have keys of their
-- own. Those that are there keep working where they did.
BEGIN;

ALTER TABLE "ApiToken" ADD COLUMN "followsOwner" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
