import { json } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "components.manage");
  const c = await validComponent(await readBody(event), null);
  const row = await db.ComponentDefinition.create({ ...c, args: json(c.args), createdById: user.id });
  await recordActivity(event, { actor: user.id, action: "created_component", entityType: "component", entityId: row.id, metadata: { name: row.name, label: row.label } });
  return row;
});
