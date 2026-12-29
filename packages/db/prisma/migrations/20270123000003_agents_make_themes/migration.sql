BEGIN;

ALTER TABLE "AgentConnection" ADD COLUMN "themes" bool DEFAULT false NOT NULL;

ALTER TABLE "Theme" ADD COLUMN "agentChange" jsonb;

COMMIT;
