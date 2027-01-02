BEGIN;

CREATE TABLE "InventoryAsset" (
  "asn" float8,
  "asnName" text DEFAULT '' NOT NULL,
  "country" text DEFAULT '' NOT NULL,
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "createdById" text,
  "customerId" text,
  "environment" text DEFAULT '' NOT NULL,
  "exposedVia" text DEFAULT '' NOT NULL,
  "exposure" text DEFAULT 'unknown' NOT NULL,
  "fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "firstSeenAt" timestamp(3),
  "hostname" text DEFAULT '' NOT NULL,
  "id" text NOT NULL,
  "inheritedTags" text[] DEFAULT '{}' NOT NULL,
  "ipKey" text,
  "ipLast" text,
  "key" text NOT NULL,
  "lastSeenAt" timestamp(3),
  "mergedIntoId" text,
  "name" text NOT NULL,
  "names" text DEFAULT '' NOT NULL,
  "os" text DEFAULT '' NOT NULL,
  "prefix" int4,
  "provider" text DEFAULT '' NOT NULL,
  "region" text DEFAULT '' NOT NULL,
  "registered" text DEFAULT '' NOT NULL,
  "retiredAt" timestamp(3),
  "retiredBy" text,
  "revision" int4 DEFAULT 1 NOT NULL,
  "sources" text[] DEFAULT '{}' NOT NULL,
  "spaceId" text NOT NULL,
  "state" text DEFAULT 'active' NOT NULL,
  "systemId" text,
  "tags" text[] DEFAULT '{}' NOT NULL,
  "type" text NOT NULL,
  "updatedAt" timestamp(3) NOT NULL,
  "winners" jsonb DEFAULT '{}'::jsonb NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "InventoryAsset_inheritedTags_elem_not_null_f1d5f8eb" CHECK (array_position("inheritedTags", NULL) IS NULL),
  CONSTRAINT "InventoryAsset_sources_elem_not_null_c1af8fa8" CHECK (array_position("sources", NULL) IS NULL),
  CONSTRAINT "InventoryAsset_tags_elem_not_null_aecbe9e2" CHECK (array_position("tags", NULL) IS NULL)
);

CREATE TABLE "InventoryCertificate" (
  "chain" text[] DEFAULT '{}' NOT NULL,
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "customerId" text,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "id" text NOT NULL,
  "issuer" text DEFAULT '' NOT NULL,
  "key" text NOT NULL,
  "names" text[] DEFAULT '{}' NOT NULL,
  "notAfter" timestamp(3),
  "notBefore" timestamp(3),
  "serial" text DEFAULT '' NOT NULL,
  "sha256" text NOT NULL,
  "subject" text DEFAULT '' NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "InventoryCertificate_chain_elem_not_null_0e86d1cd" CHECK (array_position("chain", NULL) IS NULL),
  CONSTRAINT "InventoryCertificate_names_elem_not_null_bec8d95e" CHECK (array_position("names", NULL) IS NULL)
);

CREATE TABLE "InventoryCertificateUse" (
  "assetId" text NOT NULL,
  "certificateId" text NOT NULL,
  "endedAt" timestamp(3),
  "firstSeenAt" timestamp(3) NOT NULL,
  "id" text NOT NULL,
  "key" text NOT NULL,
  "lastSeenAt" timestamp(3) NOT NULL,
  "serviceId" text,
  "sourceId" text,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryChange" (
  "after" jsonb,
  "assetId" text NOT NULL,
  "at" timestamp(3) DEFAULT (now()) NOT NULL,
  "before" jsonb,
  "byId" text,
  "customerId" text,
  "id" text NOT NULL,
  "kind" text NOT NULL,
  "observedAt" timestamp(3) NOT NULL,
  "runId" text,
  "sourceId" text,
  "what" text DEFAULT '' NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryContact" (
  "assetId" text NOT NULL,
  "field" text NOT NULL,
  "groupId" text,
  "id" text NOT NULL,
  "name" text DEFAULT '' NOT NULL,
  "order" int4 DEFAULT 0 NOT NULL,
  "sourceId" text,
  "userId" text,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryDns" (
  "assetId" text NOT NULL,
  "endedAt" timestamp(3),
  "firstSeenAt" timestamp(3) NOT NULL,
  "id" text NOT NULL,
  "lastSeenAt" timestamp(3) NOT NULL,
  "sourceId" text,
  "ttl" int4,
  "type" text NOT NULL,
  "value" text NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryEndpoint" (
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "firstSeenAt" timestamp(3) NOT NULL,
  "host" text DEFAULT '' NOT NULL,
  "id" text NOT NULL,
  "kind" text DEFAULT 'http' NOT NULL,
  "lastSeenAt" timestamp(3) NOT NULL,
  "path" text DEFAULT '/' NOT NULL,
  "serviceId" text NOT NULL,
  "sourceId" text,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryExposure" (
  "assetId" text NOT NULL,
  "byId" text,
  "held" bool DEFAULT false NOT NULL,
  "how" text DEFAULT 'direct' NOT NULL,
  "id" text NOT NULL,
  "key" text NOT NULL,
  "level" text NOT NULL,
  "note" text DEFAULT '' NOT NULL,
  "observedAt" timestamp(3) NOT NULL,
  "serviceId" text,
  "sourceId" text NOT NULL,
  "via" text DEFAULT '' NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryExternal" (
  "assetId" text NOT NULL,
  "externalId" text NOT NULL,
  "id" text NOT NULL,
  "scope" text NOT NULL,
  "sourceId" text NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryFact" (
  "assetId" text NOT NULL,
  "byId" text,
  "field" text NOT NULL,
  "held" bool DEFAULT false NOT NULL,
  "id" text NOT NULL,
  "observedAt" timestamp(3) NOT NULL,
  "origin" jsonb,
  "receivedAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "recordId" text,
  "sourceId" text NOT NULL,
  "value" jsonb NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryFinding" (
  "assetId" text NOT NULL,
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "createdById" text,
  "endpointId" text,
  "findingId" text NOT NULL,
  "id" text NOT NULL,
  "key" text NOT NULL,
  "observationId" text,
  "serviceId" text,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryImage" (
  "addedById" text,
  "assetId" text NOT NULL,
  "caption" text DEFAULT '' NOT NULL,
  "capturedAt" timestamp(3),
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "endpointId" text,
  "evidenceId" text,
  "fileId" text NOT NULL,
  "id" text NOT NULL,
  "primary" bool DEFAULT false NOT NULL,
  "redactedId" text,
  "serviceId" text,
  "sharedAs" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "sourceId" text,
  "url" text DEFAULT '' NOT NULL,
  "visibility" text DEFAULT 'internal' NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryMerge" (
  "byId" text,
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "customerId" text,
  "goneId" text NOT NULL,
  "id" text NOT NULL,
  "keptId" text NOT NULL,
  "moved" jsonb NOT NULL,
  "undoneAt" timestamp(3),
  "undoneById" text,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryNote" (
  "assetId" text NOT NULL,
  "authorId" text,
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "id" text NOT NULL,
  "serviceId" text,
  "text" text NOT NULL,
  "updatedAt" timestamp(3) NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryObservation" (
  "assetId" text NOT NULL,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "exactAt" text DEFAULT '' NOT NULL,
  "firstAt" timestamp(3) NOT NULL,
  "hash" text NOT NULL,
  "id" text NOT NULL,
  "kind" text NOT NULL,
  "lastAt" timestamp(3) NOT NULL,
  "receivedAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "recordId" text,
  "runId" text,
  "serviceId" text,
  "sourceId" text NOT NULL,
  "times" int4 DEFAULT 1 NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryPolicy" (
  "customerId" text,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "id" text NOT NULL,
  "updatedAt" timestamp(3) NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryProposal" (
  "assetId" text,
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "current" jsonb,
  "customerId" text,
  "decidedAt" timestamp(3),
  "decidedById" text,
  "engagementId" text,
  "findingId" text,
  "id" text NOT NULL,
  "key" text NOT NULL,
  "kind" text NOT NULL,
  "observedAt" timestamp(3) NOT NULL,
  "reason" text DEFAULT '' NOT NULL,
  "runId" text,
  "sourceId" text NOT NULL,
  "spaceId" text,
  "state" text DEFAULT 'open' NOT NULL,
  "suggested" jsonb NOT NULL,
  "what" text DEFAULT '' NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryRecord" (
  "assetId" text NOT NULL,
  "body" text NOT NULL,
  "cut" text[] DEFAULT '{}' NOT NULL,
  "externalId" text DEFAULT '' NOT NULL,
  "format" text DEFAULT '' NOT NULL,
  "hash" text NOT NULL,
  "id" text NOT NULL,
  "observedAt" timestamp(3) NOT NULL,
  "receivedAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "removed" text[] DEFAULT '{}' NOT NULL,
  "runId" text,
  "size" int4 NOT NULL,
  "sourceId" text NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "InventoryRecord_cut_elem_not_null_545fffb4" CHECK (array_position("cut", NULL) IS NULL),
  CONSTRAINT "InventoryRecord_removed_elem_not_null_3a4c31b9" CHECK (array_position("removed", NULL) IS NULL)
);

CREATE TABLE "InventoryRelation" (
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "endedAt" timestamp(3),
  "firstSeenAt" timestamp(3) NOT NULL,
  "fromId" text NOT NULL,
  "held" bool DEFAULT false NOT NULL,
  "id" text NOT NULL,
  "kind" text NOT NULL,
  "lastSeenAt" timestamp(3) NOT NULL,
  "sourceId" text,
  "toId" text NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryRun" (
  "counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "customerId" text,
  "done" int4 DEFAULT 0 NOT NULL,
  "error" text DEFAULT '' NOT NULL,
  "externalId" text,
  "fileName" text DEFAULT '' NOT NULL,
  "finishedAt" timestamp(3),
  "format" text DEFAULT '' NOT NULL,
  "id" text NOT NULL,
  "problems" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "progressAt" timestamp(3),
  "sourceId" text NOT NULL,
  "spaceId" text,
  "startedById" text,
  "state" text DEFAULT 'running' NOT NULL,
  "total" int4 DEFAULT 0 NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryService" (
  "asId" text,
  "assetId" text NOT NULL,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "firstSeenAt" timestamp(3) NOT NULL,
  "goneAt" timestamp(3),
  "held" bool DEFAULT false NOT NULL,
  "id" text NOT NULL,
  "lastSeenAt" timestamp(3) NOT NULL,
  "name" text DEFAULT '' NOT NULL,
  "port" int4 NOT NULL,
  "product" text DEFAULT '' NOT NULL,
  "sourceId" text,
  "state" text DEFAULT 'open' NOT NULL,
  "tls" bool DEFAULT false NOT NULL,
  "transport" text DEFAULT 'tcp' NOT NULL,
  "version" text DEFAULT '' NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventorySnapshot" (
  "approvedAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "approvedById" text,
  "assetId" text,
  "assetName" text DEFAULT '' NOT NULL,
  "declined" jsonb,
  "engagementId" text NOT NULL,
  "field" text NOT NULL,
  "id" text NOT NULL,
  "kind" text DEFAULT 'taken' NOT NULL,
  "observedAt" timestamp(3) NOT NULL,
  "revision" int4 NOT NULL,
  "sourceName" text DEFAULT '' NOT NULL,
  "state" text DEFAULT 'current' NOT NULL,
  "target" text NOT NULL,
  "text" text DEFAULT '' NOT NULL,
  "value" jsonb NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventorySource" (
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "id" text NOT NULL,
  "key" text NOT NULL,
  "kind" text NOT NULL,
  "lastGoodAt" timestamp(3),
  "lastRunAt" timestamp(3),
  "mapping" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "name" text NOT NULL,
  "problem" text DEFAULT '' NOT NULL,
  "rules" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "state" text DEFAULT 'active' NOT NULL,
  "updatedAt" timestamp(3) NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventorySpace" (
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "customerId" text,
  "id" text NOT NULL,
  "key" text NOT NULL,
  "kind" text DEFAULT 'internal' NOT NULL,
  "name" text NOT NULL,
  "note" text DEFAULT '' NOT NULL,
  "order" int4 DEFAULT 0 NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryView" (
  "createdAt" timestamp(3) DEFAULT (now()) NOT NULL,
  "customerId" text,
  "id" text NOT NULL,
  "name" text NOT NULL,
  "order" int4 DEFAULT 0 NOT NULL,
  "query" jsonb NOT NULL,
  "shared" bool DEFAULT false NOT NULL,
  "userId" text NOT NULL,
  PRIMARY KEY ("id")
);

ALTER TABLE "AgentConnection" ADD COLUMN "inventory" text DEFAULT '' NOT NULL;

ALTER TABLE "AgentConnection" ADD COLUMN "inventoryOf" text[] DEFAULT '{}' NOT NULL;

ALTER TABLE "ApiToken" ADD COLUMN "inventoryOf" text[] DEFAULT '{}' NOT NULL;

ALTER TABLE "Engagement" ADD COLUMN "gives" jsonb DEFAULT '{}'::jsonb NOT NULL;

ALTER TABLE "FieldDefinition" ADD COLUMN "appliesTo" text[] DEFAULT '{}' NOT NULL;

ALTER TABLE "FieldDefinition" ADD COLUMN "archivedAt" timestamp(3);

ALTER TABLE "FieldDefinition" ADD COLUMN "builtIn" bool DEFAULT false NOT NULL;

ALTER TABLE "FieldDefinition" ADD COLUMN "filterable" bool DEFAULT false NOT NULL;

ALTER TABLE "FieldDefinition" ADD COLUMN "multiple" bool DEFAULT false NOT NULL;

ALTER TABLE "FieldDefinition" ADD COLUMN "preset" jsonb;

ALTER TABLE "FieldDefinition" ADD COLUMN "rules" jsonb DEFAULT '{}'::jsonb NOT NULL;

ALTER TABLE "FieldDefinition" ADD COLUMN "shared" bool DEFAULT false NOT NULL;

ALTER TABLE "FieldDefinition" ADD COLUMN "sources" text[] DEFAULT '{}' NOT NULL;

ALTER TABLE "FieldDefinition" ADD COLUMN "unit" text DEFAULT '' NOT NULL;

ALTER TABLE "AgentConnection" ADD CONSTRAINT "AgentConnection_inventoryOf_elem_not_null_e04bc283" CHECK (array_position("inventoryOf", NULL) IS NULL);

ALTER TABLE "ApiToken" ADD CONSTRAINT "ApiToken_inventoryOf_elem_not_null_e04bc283" CHECK (array_position("inventoryOf", NULL) IS NULL);

ALTER TABLE "FieldDefinition" ADD CONSTRAINT "FieldDefinition_appliesTo_elem_not_null_0f9cb5c6" CHECK (array_position("appliesTo", NULL) IS NULL);

ALTER TABLE "FieldDefinition" ADD CONSTRAINT "FieldDefinition_sources_elem_not_null_c1af8fa8" CHECK (array_position("sources", NULL) IS NULL);

CREATE INDEX "InventoryAsset_place_idx" ON "InventoryAsset" ("customerId", "type", "spaceId", "ipKey", "state", "mergedIntoId");

-- Searches for any part of a name. Whoever owns a database may add pg_trgm to it. Where that isn't allowed,
-- or it isn't installed, everything works without: a search in a large inventory only takes longer.
DO $$ BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  CREATE INDEX "InventoryAsset_names_idx" ON "InventoryAsset" USING gin (names gin_trgm_ops);
EXCEPTION WHEN insufficient_privilege OR undefined_file OR undefined_object OR feature_not_supported THEN
  RAISE NOTICE 'pg_trgm can''t be added here, so searches in a large asset inventory take longer.';
END $$;

CREATE INDEX "InventoryAsset_mergedIntoId_idx" ON "InventoryAsset" ("mergedIntoId");

CREATE INDEX "InventoryAsset_registered_idx" ON "InventoryAsset" ("registered");

CREATE INDEX "InventoryAsset_spaceId_type_ipKey_idx" ON "InventoryAsset" ("spaceId", "type", "ipKey");

CREATE UNIQUE INDEX "InventoryAsset_spaceId_type_key_key" ON "InventoryAsset" ("spaceId", "type", "key");

CREATE INDEX "InventoryAsset_systemId_idx" ON "InventoryAsset" ("systemId");

CREATE INDEX "InventoryCertificate_customerId_notAfter_idx" ON "InventoryCertificate" ("customerId", "notAfter");

CREATE UNIQUE INDEX "InventoryCertificate_key_key" ON "InventoryCertificate" ("key");

CREATE INDEX "InventoryCertificateUse_assetId_idx" ON "InventoryCertificateUse" ("assetId");

CREATE INDEX "InventoryCertificateUse_certificateId_idx" ON "InventoryCertificateUse" ("certificateId");

CREATE UNIQUE INDEX "InventoryCertificateUse_key_key" ON "InventoryCertificateUse" ("key");

CREATE INDEX "InventoryCertificateUse_serviceId_idx" ON "InventoryCertificateUse" ("serviceId");

CREATE INDEX "InventoryChange_assetId_at_idx" ON "InventoryChange" ("assetId", "at");

CREATE INDEX "InventoryChange_changed_idx" ON "InventoryChange" ("customerId", "at", "id") WHERE (kind <> ALL (ARRAY['created'::text, 'filled'::text]));

CREATE INDEX "InventoryChange_customerId_at_idx" ON "InventoryChange" ("customerId", "at");

CREATE INDEX "InventoryContact_assetId_field_order_idx" ON "InventoryContact" ("assetId", "field", "order");

CREATE INDEX "InventoryContact_groupId_idx" ON "InventoryContact" ("groupId");

CREATE INDEX "InventoryContact_userId_idx" ON "InventoryContact" ("userId");

CREATE UNIQUE INDEX "InventoryDns_assetId_type_value_key" ON "InventoryDns" ("assetId", "type", "value");

CREATE UNIQUE INDEX "InventoryEndpoint_serviceId_host_path_kind_key" ON "InventoryEndpoint" ("serviceId", "host", "path", "kind");

CREATE INDEX "InventoryExposure_assetId_idx" ON "InventoryExposure" ("assetId");

CREATE UNIQUE INDEX "InventoryExposure_key_key" ON "InventoryExposure" ("key");

CREATE INDEX "InventoryExposure_serviceId_idx" ON "InventoryExposure" ("serviceId");

CREATE INDEX "InventoryExposure_sourceId_idx" ON "InventoryExposure" ("sourceId");

CREATE INDEX "InventoryExternal_assetId_idx" ON "InventoryExternal" ("assetId");

CREATE UNIQUE INDEX "InventoryExternal_sourceId_scope_externalId_key" ON "InventoryExternal" ("sourceId", "scope", "externalId");

CREATE UNIQUE INDEX "InventoryFact_assetId_field_sourceId_key" ON "InventoryFact" ("assetId", "field", "sourceId");

CREATE INDEX "InventoryFact_sourceId_idx" ON "InventoryFact" ("sourceId");

CREATE INDEX "InventoryFinding_assetId_idx" ON "InventoryFinding" ("assetId");

CREATE INDEX "InventoryFinding_endpointId_idx" ON "InventoryFinding" ("endpointId");

CREATE INDEX "InventoryFinding_findingId_idx" ON "InventoryFinding" ("findingId");

CREATE UNIQUE INDEX "InventoryFinding_key_key" ON "InventoryFinding" ("key");

CREATE INDEX "InventoryFinding_serviceId_idx" ON "InventoryFinding" ("serviceId");

CREATE INDEX "InventoryImage_assetId_createdAt_idx" ON "InventoryImage" ("assetId", "createdAt");

CREATE INDEX "InventoryImage_assetId_idx_4ebe630a" ON "InventoryImage" ("assetId");

CREATE INDEX "InventoryImage_endpointId_idx" ON "InventoryImage" ("endpointId");

CREATE INDEX "InventoryImage_fileId_idx" ON "InventoryImage" ("fileId");

CREATE INDEX "InventoryImage_redactedId_idx" ON "InventoryImage" ("redactedId");

CREATE INDEX "InventoryImage_serviceId_idx" ON "InventoryImage" ("serviceId");

CREATE INDEX "InventoryMerge_goneId_idx" ON "InventoryMerge" ("goneId");

CREATE INDEX "InventoryMerge_keptId_idx" ON "InventoryMerge" ("keptId");

CREATE INDEX "InventoryNote_assetId_idx" ON "InventoryNote" ("assetId");

CREATE INDEX "InventoryNote_serviceId_idx" ON "InventoryNote" ("serviceId");

CREATE INDEX "InventoryObservation_assetId_lastAt_idx" ON "InventoryObservation" ("assetId", "lastAt");

CREATE INDEX "InventoryObservation_recordId_idx" ON "InventoryObservation" ("recordId");

CREATE INDEX "InventoryObservation_runId_idx" ON "InventoryObservation" ("runId");

CREATE INDEX "InventoryObservation_serviceId_lastAt_idx" ON "InventoryObservation" ("serviceId", "lastAt");

CREATE UNIQUE INDEX "InventoryObservation_sourceId_hash_firstAt_key" ON "InventoryObservation" ("sourceId", "hash", "firstAt");

CREATE UNIQUE INDEX "InventoryPolicy_customerId_key" ON "InventoryPolicy" ("customerId");

CREATE INDEX "InventoryProposal_assetId_idx" ON "InventoryProposal" ("assetId");

CREATE INDEX "InventoryProposal_customerId_state_createdAt_idx" ON "InventoryProposal" ("customerId", "state", "createdAt");

CREATE INDEX "InventoryProposal_engagementId_idx" ON "InventoryProposal" ("engagementId");

CREATE INDEX "InventoryProposal_findingId_idx" ON "InventoryProposal" ("findingId");

CREATE UNIQUE INDEX "InventoryProposal_key_key" ON "InventoryProposal" ("key");

CREATE INDEX "InventoryProposal_runId_idx" ON "InventoryProposal" ("runId");

CREATE INDEX "InventoryProposal_sourceId_idx" ON "InventoryProposal" ("sourceId");

CREATE INDEX "InventoryRecord_assetId_idx" ON "InventoryRecord" ("assetId");

CREATE INDEX "InventoryRecord_receivedAt_idx" ON "InventoryRecord" ("receivedAt");

CREATE INDEX "InventoryRecord_runId_idx" ON "InventoryRecord" ("runId");

CREATE UNIQUE INDEX "InventoryRecord_sourceId_hash_key" ON "InventoryRecord" ("sourceId", "hash");

CREATE UNIQUE INDEX "InventoryRelation_fromId_toId_kind_key" ON "InventoryRelation" ("fromId", "toId", "kind");

CREATE INDEX "InventoryRelation_toId_idx" ON "InventoryRelation" ("toId");

CREATE INDEX "InventoryRun_sourceId_createdAt_idx" ON "InventoryRun" ("sourceId", "createdAt");

CREATE UNIQUE INDEX "InventoryRun_sourceId_externalId_key" ON "InventoryRun" ("sourceId", "externalId");

CREATE UNIQUE INDEX "InventoryService_assetId_transport_port_key" ON "InventoryService" ("assetId", "transport", "port");

CREATE INDEX "InventoryService_port_assetId_idx" ON "InventoryService" ("port", "assetId") WHERE (state = 'open'::text);

CREATE INDEX "InventorySnapshot_assetId_idx" ON "InventorySnapshot" ("assetId");

CREATE INDEX "InventorySnapshot_engagementId_target_field_state_idx" ON "InventorySnapshot" ("engagementId", "target", "field", "state");

CREATE UNIQUE INDEX "InventorySource_key_key" ON "InventorySource" ("key");

CREATE INDEX "InventorySpace_customerId_idx" ON "InventorySpace" ("customerId");

CREATE UNIQUE INDEX "InventorySpace_key_key" ON "InventorySpace" ("key");

CREATE INDEX "InventoryView_customerId_idx" ON "InventoryView" ("customerId");

CREATE INDEX "InventoryView_userId_idx" ON "InventoryView" ("userId");

ALTER TABLE "InventoryAsset"
ADD CONSTRAINT "InventoryAsset_customerId_fkey"
FOREIGN KEY ("customerId")
REFERENCES "Customer" ("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "InventoryAsset"
ADD CONSTRAINT "InventoryAsset_mergedIntoId_fkey"
FOREIGN KEY ("mergedIntoId")
REFERENCES "InventoryAsset" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryAsset"
ADD CONSTRAINT "InventoryAsset_spaceId_fkey"
FOREIGN KEY ("spaceId")
REFERENCES "InventorySpace" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryAsset"
ADD CONSTRAINT "InventoryAsset_systemId_fkey"
FOREIGN KEY ("systemId")
REFERENCES "System" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryCertificateUse"
ADD CONSTRAINT "InventoryCertificateUse_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryCertificateUse"
ADD CONSTRAINT "InventoryCertificateUse_certificateId_fkey"
FOREIGN KEY ("certificateId")
REFERENCES "InventoryCertificate" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryCertificateUse"
ADD CONSTRAINT "InventoryCertificateUse_serviceId_fkey"
FOREIGN KEY ("serviceId")
REFERENCES "InventoryService" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryChange"
ADD CONSTRAINT "InventoryChange_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryContact"
ADD CONSTRAINT "InventoryContact_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryContact"
ADD CONSTRAINT "InventoryContact_groupId_fkey"
FOREIGN KEY ("groupId")
REFERENCES "Group" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryContact"
ADD CONSTRAINT "InventoryContact_userId_fkey"
FOREIGN KEY ("userId")
REFERENCES "User" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryDns"
ADD CONSTRAINT "InventoryDns_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryEndpoint"
ADD CONSTRAINT "InventoryEndpoint_serviceId_fkey"
FOREIGN KEY ("serviceId")
REFERENCES "InventoryService" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryExposure"
ADD CONSTRAINT "InventoryExposure_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryExposure"
ADD CONSTRAINT "InventoryExposure_serviceId_fkey"
FOREIGN KEY ("serviceId")
REFERENCES "InventoryService" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryExposure"
ADD CONSTRAINT "InventoryExposure_sourceId_fkey"
FOREIGN KEY ("sourceId")
REFERENCES "InventorySource" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryExternal"
ADD CONSTRAINT "InventoryExternal_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryExternal"
ADD CONSTRAINT "InventoryExternal_sourceId_fkey"
FOREIGN KEY ("sourceId")
REFERENCES "InventorySource" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryFact"
ADD CONSTRAINT "InventoryFact_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryFact"
ADD CONSTRAINT "InventoryFact_sourceId_fkey"
FOREIGN KEY ("sourceId")
REFERENCES "InventorySource" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryFinding"
ADD CONSTRAINT "InventoryFinding_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryFinding"
ADD CONSTRAINT "InventoryFinding_endpointId_fkey"
FOREIGN KEY ("endpointId")
REFERENCES "InventoryEndpoint" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryFinding"
ADD CONSTRAINT "InventoryFinding_findingId_fkey"
FOREIGN KEY ("findingId")
REFERENCES "Finding" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryFinding"
ADD CONSTRAINT "InventoryFinding_serviceId_fkey"
FOREIGN KEY ("serviceId")
REFERENCES "InventoryService" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryImage"
ADD CONSTRAINT "InventoryImage_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryImage"
ADD CONSTRAINT "InventoryImage_endpointId_fkey"
FOREIGN KEY ("endpointId")
REFERENCES "InventoryEndpoint" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryImage"
ADD CONSTRAINT "InventoryImage_fileId_fkey"
FOREIGN KEY ("fileId")
REFERENCES "Asset" ("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "InventoryImage"
ADD CONSTRAINT "InventoryImage_redactedId_fkey"
FOREIGN KEY ("redactedId")
REFERENCES "Asset" ("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "InventoryImage"
ADD CONSTRAINT "InventoryImage_serviceId_fkey"
FOREIGN KEY ("serviceId")
REFERENCES "InventoryService" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryNote"
ADD CONSTRAINT "InventoryNote_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryNote"
ADD CONSTRAINT "InventoryNote_serviceId_fkey"
FOREIGN KEY ("serviceId")
REFERENCES "InventoryService" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryNote"
ADD CONSTRAINT "InventoryNote_authorId_fkey"
FOREIGN KEY ("authorId")
REFERENCES "User" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryObservation"
ADD CONSTRAINT "InventoryObservation_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryObservation"
ADD CONSTRAINT "InventoryObservation_recordId_fkey"
FOREIGN KEY ("recordId")
REFERENCES "InventoryRecord" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryObservation"
ADD CONSTRAINT "InventoryObservation_runId_fkey"
FOREIGN KEY ("runId")
REFERENCES "InventoryRun" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryObservation"
ADD CONSTRAINT "InventoryObservation_serviceId_fkey"
FOREIGN KEY ("serviceId")
REFERENCES "InventoryService" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryObservation"
ADD CONSTRAINT "InventoryObservation_sourceId_fkey"
FOREIGN KEY ("sourceId")
REFERENCES "InventorySource" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryPolicy"
ADD CONSTRAINT "InventoryPolicy_customerId_fkey"
FOREIGN KEY ("customerId")
REFERENCES "Customer" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryProposal"
ADD CONSTRAINT "InventoryProposal_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryProposal"
ADD CONSTRAINT "InventoryProposal_engagementId_fkey"
FOREIGN KEY ("engagementId")
REFERENCES "Engagement" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryProposal"
ADD CONSTRAINT "InventoryProposal_findingId_fkey"
FOREIGN KEY ("findingId")
REFERENCES "Finding" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryProposal"
ADD CONSTRAINT "InventoryProposal_runId_fkey"
FOREIGN KEY ("runId")
REFERENCES "InventoryRun" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryProposal"
ADD CONSTRAINT "InventoryProposal_sourceId_fkey"
FOREIGN KEY ("sourceId")
REFERENCES "InventorySource" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryRecord"
ADD CONSTRAINT "InventoryRecord_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryRecord"
ADD CONSTRAINT "InventoryRecord_runId_fkey"
FOREIGN KEY ("runId")
REFERENCES "InventoryRun" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventoryRecord"
ADD CONSTRAINT "InventoryRecord_sourceId_fkey"
FOREIGN KEY ("sourceId")
REFERENCES "InventorySource" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryRelation"
ADD CONSTRAINT "InventoryRelation_fromId_fkey"
FOREIGN KEY ("fromId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryRelation"
ADD CONSTRAINT "InventoryRelation_toId_fkey"
FOREIGN KEY ("toId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryRun"
ADD CONSTRAINT "InventoryRun_sourceId_fkey"
FOREIGN KEY ("sourceId")
REFERENCES "InventorySource" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryService"
ADD CONSTRAINT "InventoryService_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventorySnapshot"
ADD CONSTRAINT "InventorySnapshot_assetId_fkey"
FOREIGN KEY ("assetId")
REFERENCES "InventoryAsset" ("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "InventorySnapshot"
ADD CONSTRAINT "InventorySnapshot_engagementId_fkey"
FOREIGN KEY ("engagementId")
REFERENCES "Engagement" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventorySpace"
ADD CONSTRAINT "InventorySpace_customerId_fkey"
FOREIGN KEY ("customerId")
REFERENCES "Customer" ("id")
ON DELETE RESTRICT
ON UPDATE CASCADE;

ALTER TABLE "InventoryView"
ADD CONSTRAINT "InventoryView_customerId_fkey"
FOREIGN KEY ("customerId")
REFERENCES "Customer" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryView"
ADD CONSTRAINT "InventoryView_userId_fkey"
FOREIGN KEY ("userId")
REFERENCES "User" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

-- Nothing new gets into an engagement that is locked away (locked_engagements).
CREATE TRIGGER "InventorySnapshot_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "InventorySnapshot" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();
CREATE TRIGGER "InventoryProposal_not_locked" BEFORE INSERT OR UPDATE OF "engagementId" ON "InventoryProposal" FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();

-- Who sees it is up to each role (Settings, Asset inventory, Access). These have it from the start: whoever manages
-- everything, those who lead tests, and testers in the house. Consultants, owners and customers don't.
UPDATE "Role" SET "permissions" = "permissions" || ARRAY['inventory.view', 'inventory.view_all', 'inventory.edit']
WHERE "permissions" @> ARRAY['engagements.view_all', 'findings.write'] AND NOT 'inventory.view' = ANY("permissions");
UPDATE "Role" SET "permissions" = "permissions" || ARRAY['inventory.review', 'inventory.originals']
WHERE "permissions" @> ARRAY['engagements.view_all', 'engagements.manage', 'inventory.view'] AND NOT 'inventory.review' = ANY("permissions");
UPDATE "Role" SET "permissions" = array_append("permissions", 'inventory.manage')
WHERE "permissions" @> ARRAY['settings.manage', 'inventory.view'] AND NOT 'inventory.manage' = ANY("permissions");

COMMIT;
