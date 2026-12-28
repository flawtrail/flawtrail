-- Keys that Flawtrail makes and uses for a plugin, by the name of the setting,
-- each encrypted. Apart from its secrets, which can be sent to other systems.
BEGIN;

ALTER TABLE "Plugin" ADD COLUMN "keys" JSONB NOT NULL DEFAULT '{}';

COMMIT;
