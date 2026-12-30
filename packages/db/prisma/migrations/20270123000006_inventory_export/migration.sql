BEGIN;

-- Whoever sees a whole inventory can also download it. An administrator can take that away under Settings → Roles.
UPDATE "Role" SET "permissions" = array_append("permissions", 'inventory.export')
WHERE 'inventory.view_all' = ANY("permissions") AND NOT 'inventory.export' = ANY("permissions");

COMMIT;
