-- Tools of plugins for AI agents: what waits for a person's yes, a switch for
-- each plugin, and discussions a plugin brings along from somewhere else.
BEGIN;

ALTER TABLE "Plugin" ADD COLUMN "agentTools" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "CommentThread" ADD COLUMN "outsideKey" TEXT;

ALTER TABLE "Comment" ADD COLUMN "from" TEXT NOT NULL DEFAULT '',
ADD COLUMN "outsideKey" TEXT;

CREATE TABLE "PluginRequest" (
    "id" TEXT NOT NULL,
    "pluginId" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "who" TEXT NOT NULL DEFAULT 'edit',
    "state" TEXT NOT NULL DEFAULT 'waiting',
    "askedById" TEXT NOT NULL,
    "engagementId" TEXT,
    "findingId" TEXT,
    "answer" TEXT NOT NULL DEFAULT '',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PluginRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PluginRequest_state_engagementId_idx" ON "PluginRequest"("state", "engagementId");
CREATE INDEX "PluginRequest_pluginId_createdAt_idx" ON "PluginRequest"("pluginId", "createdAt");
CREATE INDEX "PluginRequest_askedById_idx" ON "PluginRequest"("askedById");
CREATE INDEX "PluginRequest_engagementId_idx" ON "PluginRequest"("engagementId");
CREATE INDEX "PluginRequest_findingId_idx" ON "PluginRequest"("findingId");
CREATE UNIQUE INDEX "Comment_threadId_outsideKey_key" ON "Comment"("threadId", "outsideKey");
CREATE UNIQUE INDEX "CommentThread_findingId_createdById_outsideKey_key" ON "CommentThread"("findingId", "createdById", "outsideKey");

ALTER TABLE "PluginRequest" ADD CONSTRAINT "PluginRequest_pluginId_fkey" FOREIGN KEY ("pluginId") REFERENCES "Plugin"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PluginRequest" ADD CONSTRAINT "PluginRequest_askedById_fkey" FOREIGN KEY ("askedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PluginRequest" ADD CONSTRAINT "PluginRequest_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PluginRequest" ADD CONSTRAINT "PluginRequest_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PluginRequest" ADD CONSTRAINT "PluginRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
