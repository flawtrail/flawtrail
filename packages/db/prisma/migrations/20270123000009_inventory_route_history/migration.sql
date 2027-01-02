BEGIN;

CREATE INDEX "InventoryEndpoint_service_path_method" ON "InventoryEndpoint" ("serviceId", "path", "method") WHERE "method" <> '';

CREATE TABLE "InventoryRouteRevision" (
    "id" text NOT NULL,
    "endpointId" text NOT NULL,
    "version" integer NOT NULL,
    "observedAt" timestamp(3) NOT NULL,
    "sourceId" text,
    "state" text NOT NULL,
    "status" integer,
    "changes" text[] NOT NULL,
    "schemaVersion" integer,
    "operation" jsonb,
    CONSTRAINT "InventoryRouteRevision_changes_elem_not_null_3a633e0d" CHECK (array_position("changes", NULL) IS NULL),
    CONSTRAINT "InventoryRouteRevision_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InventoryRouteRevision_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "InventoryEndpoint"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InventoryRouteRevision_endpoint_version" ON "InventoryRouteRevision"("endpointId", "version");

-- Start existing operations at the last known observation. No earlier transitions can be inferred.
INSERT INTO "InventoryRouteRevision" ("id", "endpointId", "version", "observedAt", "sourceId", "state", "status", "changes", "schemaVersion", "operation")
SELECT "id", "id", 1, "lastSeenAt", "sourceId", 'observed', ("data" #>> '{responses,-1,status}')::int,
       CASE WHEN "data" ? 'openapi' THEN ARRAY['baseline','schema'] ELSE ARRAY['baseline'] END,
       CASE WHEN "data" ? 'openapi' THEN 1 END, "data"->'openapi'
FROM "InventoryEndpoint" WHERE "method" <> '';
UPDATE "InventoryEndpoint" SET "data" = "data" || jsonb_build_object('routeState','observed','revision',1)
  || CASE WHEN "data" ? 'openapi' THEN '{"schemaVersion":1}'::jsonb ELSE '{}'::jsonb END
WHERE "method" <> '';

COMMIT;
