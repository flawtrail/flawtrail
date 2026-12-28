-- Agents can change what they submitted while it waits, and fill in what nobody has
-- written yet. People see who did it, what changed, and can put the old text back.
BEGIN;

-- The app or API key it was done with, when that writes in somebody's name.
ALTER TABLE "FindingVersion" ADD COLUMN "via" TEXT NOT NULL DEFAULT '';

-- Counts the changes, so that nobody sorts a report they haven't read as it is now.
ALTER TABLE "InboxItem" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "InboxItem" ADD COLUMN "changedAt" TIMESTAMP(3);
-- The report as it was first sent, once it was changed.
ALTER TABLE "InboxItem" ADD COLUMN "original" JSONB;

-- "Edit the report", which no connection has until somebody ticks it.
ALTER TABLE "AgentConnection" ADD COLUMN "report" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
