-- The plugin that brought a target into the scope of an engagement and keeps it up to date.
-- Without the plugin the target stays, because somebody tests by it.
BEGIN;

ALTER TABLE "ScopeItem" ADD COLUMN "pluginId" TEXT;
ALTER TABLE "ScopeItem" ADD CONSTRAINT "ScopeItem_pluginId_fkey" FOREIGN KEY ("pluginId") REFERENCES "Plugin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
