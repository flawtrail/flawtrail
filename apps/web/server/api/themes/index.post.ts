import { z } from "zod";

const body = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(500).default(""),
  preset: z.string().max(40).nullish(),
});

// A new theme starts from a preset and is published as version 1 at once, so
// reports can use it straight away.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const b = await readValid(event, body);
  const org = await prisma.orgSettings.findUnique({ where: { id: "org" } });
  const tokens = presetTokens(b.preset, org?.orgName ?? "Company");
  const anyTheme = await prisma.theme.count({ where: { archived: false } });
  const theme = await prisma.theme.create({ data: { name: b.name, description: b.description, draft: tokens as object, isDefault: anyTheme === 0, createdById: user.id } });
  await publishThemeVersion(theme.id, "First version", user.id);
  await recordActivity(event, { actor: user.id, action: "created_theme", entityType: "theme", entityId: theme.id, metadata: { name: theme.name, preset: b.preset ?? null } });
  return themeSummary(theme.id, user);
});
