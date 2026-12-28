BEGIN;

-- A list that nobody filled in was sometimes empty and sometimes not there at all, which looked the same in the app.
-- From now on it is always a list.

UPDATE "AgentConnection" SET "engagementIds" = '{}' WHERE "engagementIds" IS NULL;
ALTER TABLE "AgentConnection"
  ALTER COLUMN "engagementIds" SET DEFAULT '{}',
  ALTER COLUMN "engagementIds" SET NOT NULL,
  ADD CONSTRAINT "AgentConnection_engagementIds_elem_not_null_a148c5d3" CHECK (array_position("engagementIds", NULL) IS NULL);

UPDATE "ApiToken" SET "engagementIds" = coalesce("engagementIds", '{}'), "rights" = coalesce("rights", '{}') WHERE "engagementIds" IS NULL OR "rights" IS NULL;
ALTER TABLE "ApiToken"
  ALTER COLUMN "engagementIds" SET DEFAULT '{}',
  ALTER COLUMN "rights" SET DEFAULT '{}',
  ALTER COLUMN "engagementIds" SET NOT NULL,
  ALTER COLUMN "rights" SET NOT NULL,
  ADD CONSTRAINT "ApiToken_engagementIds_elem_not_null_a148c5d3" CHECK (array_position("engagementIds", NULL) IS NULL),
  ADD CONSTRAINT "ApiToken_rights_elem_not_null_958e7595" CHECK (array_position("rights", NULL) IS NULL);

UPDATE "Customer" SET "cleanUpWhat" = '{}' WHERE "cleanUpWhat" IS NULL;
ALTER TABLE "Customer"
  ALTER COLUMN "cleanUpWhat" SET NOT NULL,
  ADD CONSTRAINT "Customer_cleanUpWhat_elem_not_null_4f00023d" CHECK (array_position("cleanUpWhat", NULL) IS NULL);

UPDATE "EngagementCleanUp" SET "done" = coalesce("done", '{}'), "what" = coalesce("what", '{}') WHERE "done" IS NULL OR "what" IS NULL;
ALTER TABLE "EngagementCleanUp"
  ALTER COLUMN "done" SET NOT NULL,
  ALTER COLUMN "what" SET NOT NULL,
  ADD CONSTRAINT "EngagementCleanUp_done_elem_not_null_ac34859a" CHECK (array_position("done", NULL) IS NULL),
  ADD CONSTRAINT "EngagementCleanUp_what_elem_not_null_6c8eab9a" CHECK (array_position("what", NULL) IS NULL);

UPDATE "EngagementLock" SET "parts" = '{}' WHERE "parts" IS NULL;
ALTER TABLE "EngagementLock"
  ALTER COLUMN "parts" SET NOT NULL,
  ADD CONSTRAINT "EngagementLock_parts_elem_not_null_427dd8ba" CHECK (array_position("parts", NULL) IS NULL);

UPDATE "FieldDefinition" SET "options" = '{}' WHERE "options" IS NULL;
ALTER TABLE "FieldDefinition"
  ALTER COLUMN "options" SET NOT NULL,
  ADD CONSTRAINT "FieldDefinition_options_elem_not_null_cd282aaa" CHECK (array_position("options", NULL) IS NULL);

UPDATE "Finding" SET "affected" = coalesce("affected", '{}'), "references" = coalesce("references", '{}'), "tags" = coalesce("tags", '{}') WHERE "affected" IS NULL OR "references" IS NULL OR "tags" IS NULL;
ALTER TABLE "Finding"
  ALTER COLUMN "affected" SET NOT NULL,
  ALTER COLUMN "references" SET NOT NULL,
  ALTER COLUMN "tags" SET NOT NULL,
  ADD CONSTRAINT "Finding_affected_elem_not_null_09b0180c" CHECK (array_position("affected", NULL) IS NULL),
  ADD CONSTRAINT "Finding_references_elem_not_null_7610ddcb" CHECK (array_position("references", NULL) IS NULL),
  ADD CONSTRAINT "Finding_tags_elem_not_null_aecbe9e2" CHECK (array_position("tags", NULL) IS NULL);

UPDATE "FindingTemplate" SET "references" = coalesce("references", '{}'), "tags" = coalesce("tags", '{}') WHERE "references" IS NULL OR "tags" IS NULL;
ALTER TABLE "FindingTemplate"
  ALTER COLUMN "references" SET NOT NULL,
  ALTER COLUMN "tags" SET NOT NULL,
  ADD CONSTRAINT "FindingTemplate_references_elem_not_null_7610ddcb" CHECK (array_position("references", NULL) IS NULL),
  ADD CONSTRAINT "FindingTemplate_tags_elem_not_null_aecbe9e2" CHECK (array_position("tags", NULL) IS NULL);

UPDATE "InboxItem" SET "affected" = coalesce("affected", '{}'), "references" = coalesce("references", '{}') WHERE "affected" IS NULL OR "references" IS NULL;
ALTER TABLE "InboxItem"
  ALTER COLUMN "affected" SET NOT NULL,
  ALTER COLUMN "references" SET NOT NULL,
  ADD CONSTRAINT "InboxItem_affected_elem_not_null_09b0180c" CHECK (array_position("affected", NULL) IS NULL),
  ADD CONSTRAINT "InboxItem_references_elem_not_null_7610ddcb" CHECK (array_position("references", NULL) IS NULL);

UPDATE "LockedFinding" SET "fixerIds" = coalesce("fixerIds", '{}'), "groupIds" = coalesce("groupIds", '{}') WHERE "fixerIds" IS NULL OR "groupIds" IS NULL;
ALTER TABLE "LockedFinding"
  ALTER COLUMN "fixerIds" SET NOT NULL,
  ALTER COLUMN "groupIds" SET NOT NULL,
  ADD CONSTRAINT "LockedFinding_fixerIds_elem_not_null_8aa64e3f" CHECK (array_position("fixerIds", NULL) IS NULL),
  ADD CONSTRAINT "LockedFinding_groupIds_elem_not_null_a448fe2a" CHECK (array_position("groupIds", NULL) IS NULL);

UPDATE "LogEntry" SET "tags" = '{}' WHERE "tags" IS NULL;
ALTER TABLE "LogEntry"
  ALTER COLUMN "tags" SET DEFAULT '{}',
  ALTER COLUMN "tags" SET NOT NULL,
  ADD CONSTRAINT "LogEntry_tags_elem_not_null_aecbe9e2" CHECK (array_position("tags", NULL) IS NULL);

UPDATE "OrgSettings" SET "aiBlockedLabels" = coalesce("aiBlockedLabels", '{}'), "cleanUpWhat" = coalesce("cleanUpWhat", '{}') WHERE "aiBlockedLabels" IS NULL OR "cleanUpWhat" IS NULL;
ALTER TABLE "OrgSettings"
  ALTER COLUMN "aiBlockedLabels" SET NOT NULL,
  ALTER COLUMN "cleanUpWhat" SET NOT NULL,
  ADD CONSTRAINT "OrgSettings_aiBlockedLabels_elem_not_null_1a6362ec" CHECK (array_position("aiBlockedLabels", NULL) IS NULL),
  ADD CONSTRAINT "OrgSettings_cleanUpWhat_elem_not_null_4f00023d" CHECK (array_position("cleanUpWhat", NULL) IS NULL);

UPDATE "Passkey" SET "transports" = '{}' WHERE "transports" IS NULL;
ALTER TABLE "Passkey"
  ALTER COLUMN "transports" SET DEFAULT '{}',
  ALTER COLUMN "transports" SET NOT NULL,
  ADD CONSTRAINT "Passkey_transports_elem_not_null_59ec2476" CHECK (array_position("transports", NULL) IS NULL);

UPDATE "Plugin" SET "events" = coalesce("events", '{}'), "reportKeys" = coalesce("reportKeys", '{}') WHERE "events" IS NULL OR "reportKeys" IS NULL;
ALTER TABLE "Plugin"
  ALTER COLUMN "events" SET DEFAULT '{}',
  ALTER COLUMN "events" SET NOT NULL,
  ALTER COLUMN "reportKeys" SET NOT NULL,
  ADD CONSTRAINT "Plugin_events_elem_not_null_3fea1ac8" CHECK (array_position("events", NULL) IS NULL),
  ADD CONSTRAINT "Plugin_reportKeys_elem_not_null_f424fb03" CHECK (array_position("reportKeys", NULL) IS NULL);

UPDATE "PluginRepository" SET "problems" = '{}' WHERE "problems" IS NULL;
ALTER TABLE "PluginRepository"
  ALTER COLUMN "problems" SET DEFAULT '{}',
  ALTER COLUMN "problems" SET NOT NULL,
  ADD CONSTRAINT "PluginRepository_problems_elem_not_null_a2c34245" CHECK (array_position("problems", NULL) IS NULL);

UPDATE "Role" SET "permissions" = '{}' WHERE "permissions" IS NULL;
ALTER TABLE "Role"
  ALTER COLUMN "permissions" SET DEFAULT '{}',
  ALTER COLUMN "permissions" SET NOT NULL,
  ADD CONSTRAINT "Role_permissions_elem_not_null_318e2952" CHECK (array_position("permissions", NULL) IS NULL);

UPDATE "Snippet" SET "tags" = '{}' WHERE "tags" IS NULL;
ALTER TABLE "Snippet"
  ALTER COLUMN "tags" SET NOT NULL,
  ADD CONSTRAINT "Snippet_tags_elem_not_null_aecbe9e2" CHECK (array_position("tags", NULL) IS NULL);

UPDATE "SynonymGroup" SET "terms" = '{}' WHERE "terms" IS NULL;
ALTER TABLE "SynonymGroup"
  ALTER COLUMN "terms" SET DEFAULT '{}',
  ALTER COLUMN "terms" SET NOT NULL,
  ADD CONSTRAINT "SynonymGroup_terms_elem_not_null_8c5a2491" CHECK (array_position("terms", NULL) IS NULL);

UPDATE "System" SET "tags" = '{}' WHERE "tags" IS NULL;
ALTER TABLE "System"
  ALTER COLUMN "tags" SET NOT NULL,
  ADD CONSTRAINT "System_tags_elem_not_null_aecbe9e2" CHECK (array_position("tags", NULL) IS NULL);

UPDATE "TestRequest" SET "newSystems" = coalesce("newSystems", '{}'), "systemIds" = coalesce("systemIds", '{}') WHERE "newSystems" IS NULL OR "systemIds" IS NULL;
ALTER TABLE "TestRequest"
  ALTER COLUMN "newSystems" SET NOT NULL,
  ALTER COLUMN "systemIds" SET NOT NULL,
  ADD CONSTRAINT "TestRequest_newSystems_elem_not_null_da02715c" CHECK (array_position("newSystems", NULL) IS NULL),
  ADD CONSTRAINT "TestRequest_systemIds_elem_not_null_ce0a3702" CHECK (array_position("systemIds", NULL) IS NULL);

UPDATE "User" SET "emailOff" = '{}' WHERE "emailOff" IS NULL;
ALTER TABLE "User"
  ALTER COLUMN "emailOff" SET NOT NULL,
  ADD CONSTRAINT "User_emailOff_elem_not_null_37d5e162" CHECK (array_position("emailOff", NULL) IS NULL);

UPDATE "Webhook" SET "events" = '{}' WHERE "events" IS NULL;
ALTER TABLE "Webhook"
  ALTER COLUMN "events" SET DEFAULT '{}',
  ALTER COLUMN "events" SET NOT NULL,
  ADD CONSTRAINT "Webhook_events_elem_not_null_3fea1ac8" CHECK (array_position("events", NULL) IS NULL);

COMMIT;
