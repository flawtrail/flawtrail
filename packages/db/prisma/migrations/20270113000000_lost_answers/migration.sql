BEGIN;

-- A tool that never got its new keys can ask once more with the old one, for a moment.
-- Whether somebody else got them shows in what came of it.
ALTER TABLE "AgentConnectionToken" ADD COLUMN "fromId" TEXT;
CREATE INDEX "AgentConnectionToken_fromId_idx" ON "AgentConnectionToken"("fromId");

COMMIT;
