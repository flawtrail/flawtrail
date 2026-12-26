BEGIN;

-- A subject only says who somebody is together with the sign-in service it came from.
ALTER TABLE "OAuthIdentity" ADD COLUMN "issuer" TEXT NOT NULL DEFAULT '';
DROP INDEX "OAuthIdentity_provider_subject_key";
CREATE UNIQUE INDEX "OAuthIdentity_provider_issuer_subject_key" ON "OAuthIdentity"("provider", "issuer", "subject");

COMMIT;
