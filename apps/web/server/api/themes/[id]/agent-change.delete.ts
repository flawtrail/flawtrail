import { z } from "zod";

const body = z.object({ /** Of the draft that was on their screen. */ revision: z.string().max(40).optional() });

// Back to the draft from before what agents did to it, as long as it isn't published.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const { revision } = await readValid(event, body);
  const t = await undoAgentChange(param(event), revision);
  await recordActivity(event, { actor: user.id, action: "updated_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, undidAgent: true } });
  return themeSummary(t.id, user);
});
