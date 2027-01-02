BEGIN;

-- Settings → Status says what takes up space.

-- How large a light copy is. Those from before are drawn again, one at a time, and then it is known for all of them.
ALTER TABLE "LightCopy" ADD COLUMN "size" INTEGER NOT NULL DEFAULT 0;
UPDATE "LightCopy" SET "status" = 'waiting', "tries" = 0 WHERE "status" = 'made';

-- What all backups together took up right after this one, and how many there were.
ALTER TABLE "Backup" ADD COLUMN "placeBytes" BIGINT, ADD COLUMN "kept" INTEGER;

COMMIT;
