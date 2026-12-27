-- Large pictures get a light copy, which is what people look at. The original stays as it is.
BEGIN;

CREATE TABLE "LightCopy" (
    "path" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'waiting',
    "tries" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LightCopy_pkey" PRIMARY KEY ("path")
);

CREATE INDEX "LightCopy_status_createdAt_idx" ON "LightCopy"("status", "createdAt");

COMMIT;
