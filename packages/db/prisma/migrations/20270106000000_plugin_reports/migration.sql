-- What a plugin stores with findings and engagements for reports to show, by
-- its key in the plugin's storage.
BEGIN;

ALTER TABLE "Plugin" ADD COLUMN "reportKeys" TEXT[] DEFAULT ARRAY[]::TEXT[];

COMMIT;
