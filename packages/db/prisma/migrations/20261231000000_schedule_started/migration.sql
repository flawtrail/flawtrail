-- When a plugin's schedule last began, so that starting it by hand can't be
-- done more than once a minute.
BEGIN;

ALTER TABLE "PluginSchedule" ADD COLUMN "startedAt" TIMESTAMP(3);

COMMIT;
