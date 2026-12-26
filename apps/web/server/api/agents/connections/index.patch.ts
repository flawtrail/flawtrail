import { z } from "zod";

// Who may connect an app: only those who manage agents, or everybody who writes
// findings. Turning it off stops the connections of everybody else at once.
const body = z.object({ everybody: z.boolean() });

export default defineEventHandler(async (event) => {
  const me = await requirePermission(event, "agents.manage");
  const { everybody } = await readValid(event, body);
  await orgSettings();
  await prisma.orgSettings.update({ where: { id: "org" }, data: { connectApps: everybody } });
  await recordActivity(event, { actor: me, action: "updated_settings", entityType: "settings", entityId: "org", metadata: { changed: ["connectApps"], everybodyConnectsApps: everybody } });
  return { everybody };
});
