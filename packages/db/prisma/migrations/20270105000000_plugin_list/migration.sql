-- Whether the signed list of plugins and report themes is read. It is, until an
-- administrator turns it off.
BEGIN;

ALTER TABLE "OrgSettings" ADD COLUMN "pluginCatalog" BOOLEAN NOT NULL DEFAULT true;

COMMIT;
