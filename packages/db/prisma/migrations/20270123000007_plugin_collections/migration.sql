BEGIN;

ALTER TABLE "PluginDocument" ADD COLUMN "collection" text NOT NULL DEFAULT 'default';

COMMIT;
