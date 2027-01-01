BEGIN;

CREATE TABLE "InventoryApi" (
  "host" text NOT NULL,
  "id" text NOT NULL,
  "serviceId" text NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "InventoryApiVersion" (
  "apiId" text NOT NULL,
  "byId" text NOT NULL,
  "bytes" int4 NOT NULL,
  "createdAt" timestamp(3) NOT NULL,
  "digest" text NOT NULL,
  "format" text NOT NULL,
  "id" text NOT NULL,
  "manifest" jsonb NOT NULL,
  "original" text NOT NULL,
  "routes" int4 NOT NULL,
  "version" int4 NOT NULL,
  PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InventoryApi_service_host" ON "InventoryApi" ("serviceId", "host");

CREATE UNIQUE INDEX "InventoryApiVersion_api_version" ON "InventoryApiVersion" ("apiId", "version");

ALTER TABLE "InventoryApi"
ADD CONSTRAINT "InventoryApi_serviceId_fkey"
FOREIGN KEY ("serviceId")
REFERENCES "InventoryService" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE "InventoryApiVersion"
ADD CONSTRAINT "InventoryApiVersion_apiId_fkey"
FOREIGN KEY ("apiId")
REFERENCES "InventoryApi" ("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

COMMIT;
