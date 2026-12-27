-- A connected app can be for the REST API too, and a tool somebody works in can write
-- in their name. Those that are connected already are for /api/mcp, as agents.
BEGIN;

ALTER TABLE "AgentConnection" ADD COLUMN "resource" TEXT NOT NULL DEFAULT 'mcp', ADD COLUMN "direct" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
