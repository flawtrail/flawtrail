-- Groups of people, who can look after systems and fix findings together, and
-- several people on one fix. Whoever was asked to fix a finding still is.
BEGIN;

CREATE TABLE "Group" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "customerId" TEXT,
    "source" TEXT NOT NULL DEFAULT '',
    "externalId" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Group_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Group_customerId_idx" ON "Group"("customerId");
ALTER TABLE "Group" ADD CONSTRAINT "Group_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "GroupMember" (
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupMember_pkey" PRIMARY KEY ("groupId","userId")
);
CREATE INDEX "GroupMember_userId_idx" ON "GroupMember"("userId");
ALTER TABLE "GroupMember" ADD CONSTRAINT "GroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupMember" ADD CONSTRAINT "GroupMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SystemOwnerGroup" (
    "systemId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'technical',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemOwnerGroup_pkey" PRIMARY KEY ("systemId","groupId")
);
CREATE INDEX "SystemOwnerGroup_groupId_idx" ON "SystemOwnerGroup"("groupId");
ALTER TABLE "SystemOwnerGroup" ADD CONSTRAINT "SystemOwnerGroup_systemId_fkey" FOREIGN KEY ("systemId") REFERENCES "System"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SystemOwnerGroup" ADD CONSTRAINT "SystemOwnerGroup_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FindingFixer" (
    "findingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FindingFixer_pkey" PRIMARY KEY ("findingId","userId")
);
CREATE INDEX "FindingFixer_userId_idx" ON "FindingFixer"("userId");
ALTER TABLE "FindingFixer" ADD CONSTRAINT "FindingFixer_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FindingFixer" ADD CONSTRAINT "FindingFixer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FindingFixerGroup" (
    "findingId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FindingFixerGroup_pkey" PRIMARY KEY ("findingId","groupId")
);
CREATE INDEX "FindingFixerGroup_groupId_idx" ON "FindingFixerGroup"("groupId");
ALTER TABLE "FindingFixerGroup" ADD CONSTRAINT "FindingFixerGroup_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FindingFixerGroup" ADD CONSTRAINT "FindingFixerGroup_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "FindingFixer" ("findingId", "userId") SELECT "id", "fixAssigneeId" FROM "Finding" WHERE "fixAssigneeId" IS NOT NULL;
ALTER TABLE "Finding" DROP COLUMN "fixAssigneeId";

ALTER TABLE "OAuthIdentity" ADD COLUMN "groups" JSONB NOT NULL DEFAULT '[]', ADD COLUMN "groupsAt" TIMESTAMP(3);
ALTER TABLE "AuthProvider" ADD COLUMN "groupSync" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "groupsClaim" TEXT NOT NULL DEFAULT 'groups';

COMMIT;
