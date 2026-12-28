import { PLUGIN_ID } from "@flawtrail/plugin-kit";
import { z } from "zod";
import { there } from "@flawtrail/db";

const text = (max: number, message: string) => z.string().trim().min(1, message).max(max);
const body = z.object({
  id: z.string().trim().min(2, "Enter an ID.").max(40).regex(PLUGIN_ID, "Use lowercase letters, digits and dashes, like quiet-serif."),
  name: text(60, "Enter a name."),
  version: z.string().trim().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/, "Use a version like 1.4.0."),
  description: text(300, "Enter a description."),
  publisher: text(80, "Enter who made it."),
  license: text(60, "Choose a licence."),
  source: z.union([z.literal(""), z.url({ protocol: /^https$/, error: "Use a URL that starts with https://." }).max(300)]).default(""),
  fonts: z.record(z.string().max(80), z.string().max(80)).default({}),
  pictures: z.array(z.string().max(120)).max(40).default([]),
});

// The file to hand in, with a made-up company in place of this one. The answer
// holds the file itself: what someone looks at is exactly what they save.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const details = await readValid(event, body);
  const { text: file, sha256, file: shared, changes, mentions } = await shareTheme(t, details);
  there(await db.Theme.where({ id: t.id }).updateFirst({ shared: details }));
  await recordActivity(event, { actor: user.id, action: "shared_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, as: details.id, version: details.version } });
  return { file, name: `${details.id}-${details.version}.report-theme.json`, sha256, size: Buffer.byteLength(file), changes, mentions, upload: uploadAddress(), preview: themePreview(shared, sha256) };
});
