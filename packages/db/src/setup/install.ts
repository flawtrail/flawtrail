import { BUILTIN_ROLES, COMMON_SYNONYMS, FIRST_ADMIN_EMAIL, type ThemeTokens } from "@flawtrail/core";
import { STARTER_EXAMPLES } from "@flawtrail/renderer/custom";
import type { Db } from "../client";
import { addInventoryDefaults } from "../inventory/policy";
import { hashPassword } from "../password";
import { addAll, count, json, there } from "../query";
import { sql } from "../sql";
import { CHECKLISTS, FINDING_TEMPLATES, SNIPPETS } from "./library";
import { oneTimePassword } from "./password";
import { addShippedThemes } from "./themes";

/** The built-in roles that are missing. Those that exist stay as administrators have set them. */
export async function addRoles(db: Db): Promise<void> {
  await addAll(
    db,
    "Role",
    BUILTIN_ROLES.map((r) => ({ key: r.key, name: r.name, description: r.description, permissions: r.permissions, builtIn: true })),
    { skip: true },
  );
}

interface StarterOptions {
  createdById: string;
  createdAt?: Date;
  /** What goes into every theme. */
  theme?: { companyName: string; labels: ThemeTokens["labels"] };
}

/** Report themes, components, finding templates, checklists, snippets and search synonyms to start from. Kinds that already have something are left alone. */
export async function addStarterLibrary(db: Db, { createdById, createdAt = new Date(), theme }: StarterOptions): Promise<void> {
  const made = { createdById, createdAt };
  if (!(await count(db.Theme))) await addShippedThemes(db, { ...made, own: theme });
  if (!(await count(db.ComponentDefinition))) {
    await addAll(
      db,
      "ComponentDefinition",
      STARTER_EXAMPLES.map((e) => ({ name: e.name, label: e.label, icon: e.icon, description: e.description, inline: e.inline, template: e.template, css: e.css, args: json(e.args), createdById })),
    );
  }
  if (!(await count(db.FindingTemplate))) {
    await addAll(
      db,
      "FindingTemplate",
      FINDING_TEMPLATES.map((t) => ({ ...t, description: json(t.description), impact: json(t.impact), recommendation: json(t.recommendation), ...made })),
    );
  }
  if (!(await count(db.ChecklistTemplate))) await addAll(db, "ChecklistTemplate", CHECKLISTS.map((c) => ({ name: c.name, description: c.description, items: json(c.items), ...made })));
  if (!(await count(db.Snippet))) await addAll(db, "Snippet", SNIPPETS.map((s) => ({ name: s.name, description: s.description, tags: s.tags, content: json(s.content), createdById })));
  if (!(await count(db.SynonymGroup))) await addAll(db, "SynonymGroup", COMMON_SYNONYMS.map((terms) => ({ terms })));
}

/**
 * What a new installation needs. An empty one also gets the starter library and
 * its first administrator, with a password that works once: returned here, and
 * nowhere else. Safe to run on every start.
 */
export async function install(db: Db): Promise<{ email: string; password: string } | null> {
  await addRoles(db);
  // Not an upsert: with two servers that start together, both would find nothing and one would fail.
  await addAll(db, "OrgSettings", [{ id: "org" }], { skip: true });
  await addInventoryDefaults(db);
  const password = oneTimePassword();
  const passwordHash = await hashPassword(password);
  const admin = await db.transaction(
    async (tx) => {
      // Two that start together would both see an empty installation.
      await tx.run(sql`SELECT pg_advisory_xact_lock(hashtext('flawtrail-setup'))`);
      if (await count(tx.User.where({ kind: "human" }))) return null;
      const role = there(await tx.Role.first({ key: "admin" }));
      const user = await tx.User.create({ email: FIRST_ADMIN_EMAIL, name: "Admin", title: "Administrator", roleId: role.id, passwordHash, passwordOnce: true });
      await tx.ActivityEvent.create({ action: "created_user", entityType: "user", entityId: user.id, metadata: { name: user.name, role: "admin", setup: true } });
      await addStarterLibrary(tx, { createdById: user.id });
      return user;
    },
    { timeout: 60_000 },
  );
  return admin && { email: admin.email, password };
}
