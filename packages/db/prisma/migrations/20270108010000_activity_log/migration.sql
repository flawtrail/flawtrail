-- The activity log of an engagement: who did what, from where, against what and when.
BEGIN;

CREATE TABLE "LogEntry" (
    "id" TEXT NOT NULL,
    "engagementId" TEXT NOT NULL,
    "authorId" TEXT,
    "who" TEXT NOT NULL,
    "tokenId" TEXT,
    "key" TEXT,
    "importId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "tool" TEXT NOT NULL DEFAULT '',
    "command" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "target" TEXT NOT NULL DEFAULT '',
    "account" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "output" TEXT NOT NULL DEFAULT '',
    "outcome" TEXT NOT NULL DEFAULT '',
    "tags" TEXT[],
    "findingId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" TIMESTAMP(3),
    "editedById" TEXT,

    CONSTRAINT "LogEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LogEntry_engagementId_startedAt_id_idx" ON "LogEntry"("engagementId", "startedAt", "id");

CREATE INDEX "LogEntry_engagementId_importId_idx" ON "LogEntry"("engagementId", "importId");

CREATE INDEX "LogEntry_findingId_idx" ON "LogEntry"("findingId");

CREATE INDEX "LogEntry_authorId_idx" ON "LogEntry"("authorId");

CREATE UNIQUE INDEX "LogEntry_engagementId_key_key" ON "LogEntry"("engagementId", "key");

ALTER TABLE "LogEntry" ADD CONSTRAINT "LogEntry_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LogEntry" ADD CONSTRAINT "LogEntry_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LogEntry" ADD CONSTRAINT "LogEntry_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LogEntry" ADD CONSTRAINT "LogEntry_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
