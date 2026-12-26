import { PLUGIN_ID } from "@flawtrail/plugin-kit";
import { z } from "zod";

const text = (max: number, message: string) => z.string().trim().min(1, message).max(max);
const body = z.object({
  id: z.string().trim().min(2, "Give it a short id.").max(40).regex(PLUGIN_ID, "Use small letters, digits and dashes, like quiet-serif."),
  name: text(60, "Give it a name."),
  version: z.string().trim().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/, "Use a version like 1.4.0."),
  description: text(300, "Say in a sentence what it is like."),
  publisher: text(80, "Say who made it."),
  license: text(60, "Choose a licence."),
  source: z.union([z.literal(""), z.url({ protocol: /^https$/, error: "Use an address that starts with https://." }).max(300)]).default(""),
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
  await prisma.theme.update({ where: { id: t.id }, data: { shared: details } });
  await recordActivity(event, { actor: user.id, action: "shared_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, as: details.id, version: details.version } });
  return { file, name: `${details.id}-${details.version}.report-theme.json`, sha256, size: Buffer.byteLength(file), changes, mentions, upload: uploadAddress(), preview: themePreview(shared, sha256) };
});
