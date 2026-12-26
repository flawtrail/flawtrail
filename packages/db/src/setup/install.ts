import { BUILTIN_ROLES, COMMON_SYNONYMS, FIRST_ADMIN_EMAIL, THEME_PRESETS, parseThemeTokens } from "@flawtrail/core";
import { STARTER_EXAMPLES } from "@flawtrail/renderer/custom";
import type { Prisma, PrismaClient } from "../generated/client";
import { hashPassword } from "../password";
import { CHECKLISTS, FINDING_TEMPLATES, SNIPPETS } from "./library";
import { oneTimePassword } from "./password";

type Db = PrismaClient | Prisma.TransactionClient;

/** The built-in roles that are missing. Those that exist stay as administrators have set them. */
export async function addRoles(db: Db): Promise<void> {
  await db.role.createMany({
    data: BUILTIN_ROLES.map((r) => ({ key: r.key, name: r.name, description: r.description, permissions: r.permissions, builtIn: true })),
    skipDuplicates: true,
  });
}

interface StarterOptions {
  createdById: string;
  createdAt?: Date;
  /** What goes into every theme, such as the organisation's name. */
  theme?: object;
}

/** Report themes, components, finding templates, checklists, snippets and search synonyms to start from. Kinds that already have something are left alone. */
export async function addStarterLibrary(db: Db, { createdById, createdAt = new Date(), theme = {} }: StarterOptions): Promise<void> {
  const made = { createdById, createdAt };
  if (!(await db.theme.count())) {
    for (const [i, t] of THEME_PRESETS.entries()) {
      const tokens = parseThemeTokens({ ...theme, ...(t.tokens as object) });
      const row = await db.theme.create({ data: { name: t.name, description: t.description, draft: tokens, isDefault: i === 0, ...made } });
      const version = await db.themeVersion.create({ data: { themeId: row.id, number: 1, tokens, note: "First version", ...made } });
      await db.theme.update({ where: { id: row.id }, data: { latestVersionId: version.id } });
    }
  }
  if (!(await db.componentDefinition.count())) {
    await db.componentDefinition.createMany({
      data: STARTER_EXAMPLES.map((e) => ({ name: e.name, label: e.label, icon: e.icon, description: e.description, inline: e.inline, template: e.template, css: e.css, args: e.args as object, createdById })),
    });
  }
  if (!(await db.findingTemplate.count())) {
    await db.findingTemplate.createMany({
      data: FINDING_TEMPLATES.map((t) => ({ ...t, description: t.description as object, impact: t.impact as object, recommendation: t.recommendation as object, ...made })),
    });
  }
  if (!(await db.checklistTemplate.count())) {
    await db.checklistTemplate.createMany({ data: CHECKLISTS.map((c) => ({ name: c.name, description: c.description, items: c.items, ...made })) });
  }
  if (!(await db.snippet.count())) {
    await db.snippet.createMany({ data: SNIPPETS.map((s) => ({ name: s.name, description: s.description, tags: s.tags, content: s.content as object, createdById })) });
  }
  if (!(await db.synonymGroup.count())) await db.synonymGroup.createMany({ data: COMMON_SYNONYMS.map((terms) => ({ terms })) });
}

/**
 * What a new installation needs. An empty one also gets the starter library and
 * its first administrator, with a password that works once: returned here, and
 * nowhere else. Safe to run on every start.
 */
export async function install(prisma: PrismaClient): Promise<{ email: string; password: string } | null> {
  await addRoles(prisma);
  await prisma.orgSettings.upsert({ where: { id: "org" }, update: {}, create: { id: "org" } });
  const password = oneTimePassword();
  const passwordHash = await hashPassword(password);
  const admin = await prisma.$transaction(
    async (tx) => {
      // Two that start together would both see an empty installation.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flawtrail-setup'))`;
      if (await tx.user.count({ where: { kind: "human" } })) return null;
      const role = await tx.role.findUniqueOrThrow({ where: { key: "admin" } });
      const user = await tx.user.create({ data: { email: FIRST_ADMIN_EMAIL, name: "Admin", title: "Administrator", roleId: role.id, passwordHash, passwordOnce: true } });
      await tx.activityEvent.create({ data: { action: "created_user", entityType: "user", entityId: user.id, metadata: { name: user.name, role: "admin", setup: true } } });
      await addStarterLibrary(tx, { createdById: user.id });
      return user;
    },
    { timeout: 60_000, maxWait: 60_000 },
  );
  return admin && { email: admin.email, password };
}
