-- Locking engagements away with a passphrase, and deleting parts of them after a time.
BEGIN;

ALTER TABLE "OrgSettings"
  ADD COLUMN "cleanUpMonths" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "cleanUpWhat" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "Customer"
  ADD COLUMN "cleanUpMonths" INTEGER,
  ADD COLUMN "cleanUpWhat" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "Engagement"
  ADD COLUMN "lock" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "keepUntil" TIMESTAMP(3),
  ADD COLUMN "keepReason" TEXT NOT NULL DEFAULT '';

CREATE TABLE "EngagementLock" (
    "engagementId" TEXT NOT NULL,
    "stretch" JSONB NOT NULL,
    "publicKey" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "lockedById" TEXT,
    "madeAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "header" BYTEA,
    "parts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "bytes" BIGINT NOT NULL DEFAULT 0,
    "contents" JSONB NOT NULL DEFAULT '{}',
    "readUntil" TIMESTAMP(3),
    "openedById" TEXT,
    "error" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "EngagementLock_pkey" PRIMARY KEY ("engagementId")
);

CREATE TABLE "LockedFinding" (
    "id" TEXT NOT NULL,
    "engagementId" TEXT NOT NULL,
    "number" INTEGER,
    "severity" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "status" TEXT,
    "systemId" TEXT,
    "releasedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "statusChangedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "fixerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "groupIds" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "LockedFinding_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EngagementCleanUp" (
    "engagementId" TEXT NOT NULL,
    "what" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "dueAt" TIMESTAMP(3),
    "announcedAt" TIMESTAMP(3),
    "remindedAt" TIMESTAMP(3),
    "done" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "doneAt" TIMESTAMP(3),
    "waits" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "EngagementCleanUp_pkey" PRIMARY KEY ("engagementId")
);

CREATE TABLE "RemovedFile" (
    "path" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemovedFile_pkey" PRIMARY KEY ("path")
);

CREATE INDEX "LockedFinding_engagementId_idx" ON "LockedFinding"("engagementId");
CREATE INDEX "LockedFinding_systemId_idx" ON "LockedFinding"("systemId");
CREATE INDEX "EngagementCleanUp_dueAt_idx" ON "EngagementCleanUp"("dueAt");

ALTER TABLE "EngagementLock" ADD CONSTRAINT "EngagementLock_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EngagementLock" ADD CONSTRAINT "EngagementLock_lockedById_fkey" FOREIGN KEY ("lockedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LockedFinding" ADD CONSTRAINT "LockedFinding_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LockedFinding" ADD CONSTRAINT "LockedFinding_systemId_fkey" FOREIGN KEY ("systemId") REFERENCES "System"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EngagementCleanUp" ADD CONSTRAINT "EngagementCleanUp_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The columns that go into the locked file (CUT in src/lock/tables.ts) are empty while an
-- engagement is locked away, whatever a request that was still on its way wanted to save.
ALTER TABLE "Engagement" ADD CONSTRAINT "Engagement_locked_is_empty" CHECK (
  "lock" NOT IN ('locked', 'unlocking')
  OR ("summary" = '' AND "subtitle" = '' AND "fields" = '{}'::jsonb AND "reportYjs" IS NULL AND "letter" IS NULL)
);

-- And nothing new gets into one. It waits for whoever is locking it away, as the foreign
-- key would, so it sees what became of it.
CREATE OR REPLACE FUNCTION "refuseRowOfLocked"() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE now_it_is TEXT; BEGIN
  IF NEW."engagementId" IS NULL THEN RETURN NEW; END IF;
  SELECT e."lock" INTO now_it_is FROM "Engagement" e WHERE e."id" = NEW."engagementId" FOR KEY SHARE;
  IF now_it_is IN ('locked', 'unlocking') THEN
    RAISE EXCEPTION 'This engagement is locked away.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "ScopeItem_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "ScopeItem" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "ReportSection_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "ReportSection" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "AttackPath_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "AttackPath" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "EngagementNote_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "EngagementNote" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "Finding_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "Finding" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "CommentThread_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "CommentThread" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "EngagementChecklist_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "EngagementChecklist" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "ImportBatch_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "ImportBatch" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "ReportVersion_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "ReportVersion" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "PdfPassword_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "PdfPassword" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "PluginStore_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "PluginStore" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "PluginRequest_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "PluginRequest" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "LogEntry_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "LogEntry" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "TestRequest_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "TestRequest" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "Asset_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "Asset" FOR EACH ROW WHEN (NEW."kind" <> 'locked') EXECUTE FUNCTION "refuseRowOfLocked"();

-- A permission of its own, for the roles that plan engagements and deliver reports.
UPDATE "Role" SET "permissions" = array_append("permissions", 'engagements.lock')
WHERE NOT 'engagements.lock' = ANY("permissions")
  AND "permissions" @> ARRAY['engagements.view_all', 'engagements.manage', 'reports.deliver'];

COMMIT;
