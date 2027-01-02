BEGIN;

CREATE TABLE "InventorySignal" (
  "changedAt" timestamp(3) NOT NULL,
  "expected" text NOT NULL,
  "externalId" text NOT NULL,
  "firstAt" timestamp(3) NOT NULL,
  "id" text NOT NULL,
  "key" text NOT NULL,
  "kind" text NOT NULL,
  "lastAt" timestamp(3) NOT NULL,
  "observed" text NOT NULL,
  "port" int4,
  "revision" int4 NOT NULL,
  "status" text NOT NULL,
  "title" text NOT NULL,
  "transport" text,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventorySignalEvent" (
  "action" text NOT NULL,
  "at" timestamp(3) NOT NULL,
  "byId" text,
  "details" jsonb NOT NULL,
  "id" text NOT NULL,
  "revision" int4 NOT NULL,
  "signalId" text NOT NULL,
  PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InventorySignal_externalId_key_key" ON "InventorySignal" ("externalId", "key");

CREATE INDEX "InventorySignal_status_kind_changedAt_id_idx" ON "InventorySignal" ("status", "kind", "changedAt", "id");

CREATE INDEX "InventorySignalEvent_at_idx" ON "InventorySignalEvent" ("at");

CREATE UNIQUE INDEX "InventorySignalEvent_signalId_revision_key" ON "InventorySignalEvent" ("signalId", "revision");

ALTER TABLE "InventorySignal"
ADD CONSTRAINT "InventorySignal_externalId_fkey"
FOREIGN KEY ("externalId")
REFERENCES "InventoryExternal" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventorySignalEvent"
ADD CONSTRAINT "InventorySignalEvent_signalId_fkey"
FOREIGN KEY ("signalId")
REFERENCES "InventorySignal" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

COMMIT;
