-- Tests that people ask for, how often systems are tested again, and which test
-- came before an engagement. Nobody can ask until an administrator turns it on.
BEGIN;

ALTER TABLE "OrgSettings"
  ADD COLUMN "askOwners" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "askCustomers" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "askQuestions" JSONB NOT NULL DEFAULT '[{"id":"personal-data","question":"Does it hold personal data?","type":"choice","options":["No","Yes, names and contact details","Yes, also sensitive data"],"required":true,"for":"everyone"}]',
  ADD COLUMN "retestMonths" INTEGER,
  ADD COLUMN "retestRemindWeeks" INTEGER NOT NULL DEFAULT 8;

ALTER TABLE "System" ADD COLUMN "retestMonths" INTEGER;

ALTER TABLE "Engagement" ADD COLUMN "earlierId" TEXT;
CREATE INDEX "Engagement_earlierId_idx" ON "Engagement"("earlierId");
ALTER TABLE "Engagement" ADD CONSTRAINT "Engagement_earlierId_fkey" FOREIGN KEY ("earlierId") REFERENCES "Engagement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "TestRequest" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'draft',
    "news" TEXT NOT NULL DEFAULT 'asked',
    "askedById" TEXT,
    "customerId" TEXT,
    "systemIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "newSystems" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "kind" TEXT NOT NULL DEFAULT '',
    "place" TEXT NOT NULL DEFAULT '',
    "worries" TEXT NOT NULL DEFAULT '',
    "readyFrom" DATE,
    "neededBy" DATE,
    "why" TEXT NOT NULL DEFAULT '',
    "notOn" TEXT NOT NULL DEFAULT '',
    "contactId" TEXT,
    "answers" JSONB NOT NULL DEFAULT '[]',
    "earlierId" TEXT,
    "sameScope" BOOLEAN NOT NULL DEFAULT true,
    "messages" JSONB NOT NULL DEFAULT '[]',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "reason" TEXT NOT NULL DEFAULT '',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "engagementId" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TestRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TestRequest_engagementId_key" ON "TestRequest"("engagementId");
CREATE INDEX "TestRequest_state_idx" ON "TestRequest"("state");
CREATE INDEX "TestRequest_askedById_idx" ON "TestRequest"("askedById");
CREATE INDEX "TestRequest_contactId_idx" ON "TestRequest"("contactId");
CREATE INDEX "TestRequest_customerId_idx" ON "TestRequest"("customerId");
CREATE INDEX "TestRequest_systemIds_idx" ON "TestRequest" USING GIN ("systemIds");

ALTER TABLE "TestRequest" ADD CONSTRAINT "TestRequest_askedById_fkey" FOREIGN KEY ("askedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TestRequest" ADD CONSTRAINT "TestRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TestRequest" ADD CONSTRAINT "TestRequest_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TestRequest" ADD CONSTRAINT "TestRequest_earlierId_fkey" FOREIGN KEY ("earlierId") REFERENCES "Engagement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TestRequest" ADD CONSTRAINT "TestRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TestRequest" ADD CONSTRAINT "TestRequest_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
