BEGIN;

CREATE TABLE "PluginDocument" (
  "author" text NOT NULL,
  "content" jsonb NOT NULL,
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "customerId" text,
  "engagementId" text,
  "findingId" text,
  "id" text NOT NULL,
  "pluginId" text NOT NULL,
  "preview" text DEFAULT '' NOT NULL,
  "revision" int4 DEFAULT 1 NOT NULL,
  "title" text NOT NULL,
  "updatedAt" timestamp(3) NOT NULL,
  CONSTRAINT "PluginDocument_single_owner" CHECK (num_nonnulls("customerId", "engagementId", "findingId") = 1),
  PRIMARY KEY ("id")
);

CREATE TABLE "PluginDocumentRevision" (
  "author" text NOT NULL,
  "content" jsonb NOT NULL,
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "documentId" text NOT NULL,
  "id" text NOT NULL,
  "revision" int4 NOT NULL,
  "title" text NOT NULL,
  PRIMARY KEY ("id")
);

CREATE INDEX "PluginDocument_customerId_idx_b2a8a46c" ON "PluginDocument" ("customerId");

CREATE INDEX "PluginDocument_engagementId_idx_33ce3df1" ON "PluginDocument" ("engagementId");

CREATE INDEX "PluginDocument_findingId_idx_813b79f2" ON "PluginDocument" ("findingId");

CREATE INDEX "PluginDocument_pluginId_idx_32c3e11d" ON "PluginDocument" ("pluginId");

CREATE UNIQUE INDEX "PluginDocumentRevision_documentId_revision_key" ON "PluginDocumentRevision" ("documentId", "revision");

ALTER TABLE "PluginDocument"
ADD CONSTRAINT "PluginDocument_customerId_fkey"
FOREIGN KEY ("customerId")
REFERENCES "Customer" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "PluginDocument"
ADD CONSTRAINT "PluginDocument_engagementId_fkey"
FOREIGN KEY ("engagementId")
REFERENCES "Engagement" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "PluginDocument"
ADD CONSTRAINT "PluginDocument_findingId_fkey"
FOREIGN KEY ("findingId")
REFERENCES "Finding" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "PluginDocument"
ADD CONSTRAINT "PluginDocument_pluginId_fkey"
FOREIGN KEY ("pluginId")
REFERENCES "Plugin" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "PluginDocumentRevision"
ADD CONSTRAINT "PluginDocumentRevision_documentId_fkey"
FOREIGN KEY ("documentId")
REFERENCES "PluginDocument" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

COMMIT;
