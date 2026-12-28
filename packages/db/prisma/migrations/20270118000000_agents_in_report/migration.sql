-- The team in a report is its people. An engagement can choose to list its AI agents too.
BEGIN;
ALTER TABLE "Engagement" ADD COLUMN "agentsInReport" BOOLEAN NOT NULL DEFAULT false;
COMMIT;
