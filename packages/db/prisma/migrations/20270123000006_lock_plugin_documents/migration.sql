BEGIN;

CREATE TRIGGER "PluginDocument_not_locked"
BEFORE INSERT OR UPDATE OF "engagementId" ON "PluginDocument"
FOR EACH ROW EXECUTE FUNCTION "refuseRowOfLocked"();

COMMIT;
