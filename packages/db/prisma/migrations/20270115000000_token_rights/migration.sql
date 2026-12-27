-- What a token may do is chosen one by one, and it can be limited to some engagements.
BEGIN;

ALTER TABLE "ApiToken" ADD COLUMN "rights" TEXT[],
ADD COLUMN "everywhere" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "engagementIds" TEXT[];

-- Those that are there keep what they could do, wherever their agent is. None of them could make engagements.
UPDATE "ApiToken" SET "rights" = CASE WHEN "scope" = 'write' THEN ARRAY['findings', 'log', 'imports'] ELSE ARRAY[]::TEXT[] END, "everywhere" = true, "engagementIds" = ARRAY[]::TEXT[];

ALTER TABLE "ApiToken" DROP COLUMN "scope";

COMMIT;
