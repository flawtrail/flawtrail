BEGIN;

ALTER TABLE "InventoryEndpoint" ADD COLUMN "method" text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX "InventoryEndpoint_route_key" ON "InventoryEndpoint" ("serviceId", "host", "path", "kind", "method");
DROP INDEX "InventoryEndpoint_serviceId_host_path_kind_key";

COMMIT;
