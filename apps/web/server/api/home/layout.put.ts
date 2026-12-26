import { WIDGET_IDS, layoutSchema, pluginWidget, readLayout } from "@flawtrail/core";
import { Prisma } from "@flawtrail/db";
import { z } from "zod";
import { activePlugins } from "../../utils/plugins/active";

// The home page as this person arranged it; null puts the standard view back.
// Whether they may have a widget is asked every time it is shown.
const body = z.object({ layout: layoutSchema.nullable() });

export default defineEventHandler(async (event) => {
  const { id: userId } = await requireUser(event);
  const b = await readValid(event, body);
  const known = [...WIDGET_IDS, ...(await activePlugins()).flatMap((p) => p.package.manifest.widgets.map((w) => pluginWidget(p.id, w.id)))];
  const layout = (readLayout(b.layout, known) ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull;
  await prisma.dashboard.upsert({ where: { userId }, create: { userId, layout }, update: { layout } });
  return { ok: true };
});
