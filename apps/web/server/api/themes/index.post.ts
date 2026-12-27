import { z } from "zod";

const body = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(500).default(""),
  /** The id of a theme that comes with Flawtrail. The first of them without one. */
  preset: z.string().max(40).nullish(),
});

// A new theme starts from one that comes with Flawtrail, as that is now, and
// is published as version 1 at once, so reports can use it straight away. It
// knows what it started from, and is offered its new versions.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const b = await readValid(event, body);
  const { theme: file, version } = await themeToStartFrom(b.preset);
  const { theme } = await installTheme(user, file, { source: version.source, sha256: version.sha256, trust: version.trust }, { name: b.name, description: b.description });
  await recordActivity(event, { actor: user.id, action: "created_theme", entityType: "theme", entityId: theme.id, metadata: { name: theme.name, preset: file.id, version: file.version } });
  return themeSummary(theme.id, user);
});
