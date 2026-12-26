-- A connected app can be let in to everything its person can write in, now and
-- later. Those that are connected already keep the engagements chosen for them.
BEGIN;

ALTER TABLE "AgentConnection" ADD COLUMN "everywhere" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
