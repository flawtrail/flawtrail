import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { customComponentInputSchema, moveThemeAssets, parseThemeTokens, settledOrigin, settleTheme, themeOrigin, type ThemeOrigin, type ThemeTokens } from "@flawtrail/core";
import { buildThemes, type BuiltTheme } from "@flawtrail/plugin-kit/theme-folder";
import { Prisma, type PrismaClient } from "../generated/client";
import { storeAsset } from "../storage";
import { SetupError } from "./error";

// The report themes that come with Flawtrail: a new installation gets them with
// where they are from, so it is offered their updates, and one that had them
// before themes had versions is told afterwards what it has.

const json = (v: unknown) => v as Prisma.InputJsonValue;

/** Those in themes/ of the repository. The images of the worker and the setup have that folder too. */
export async function shippedThemes(): Promise<BuiltTheme[]> {
  let root = import.meta.dirname;
  while (!existsSync(join(root, "themes/versions.json"))) {
    if (dirname(root) === root) throw new SetupError("The folder with the report themes that come with Flawtrail is missing.");
    root = dirname(root);
  }
  return buildThemes(join(root, "themes"));
}

interface Starter {
  createdById: string;
  createdAt: Date;
  /** What the organisation has of its own in every theme. */
  own?: { companyName?: string; labels?: ThemeTokens["labels"] };
}

/** All of them, published. The first is the default. */
export async function addShippedThemes(db: Prisma.TransactionClient, { own = {}, ...made }: Starter): Promise<void> {
  for (const [i, { theme: file, sha256 }] of (await shippedThemes()).entries()) {
    const asWritten = parseThemeTokens(file.tokens);
    const settled = settleTheme(asWritten, file.demo, { companyName: own.companyName ?? "Company", logo: null, logoInverse: null });
    const places = new Map<string, string>();
    for (const a of file.assets) {
      const kind = asWritten.fonts.custom.some((f) => f.assetId === a.id) ? "font" : "image";
      // By nobody: whoever sets this up may not be in the database yet.
      places.set(a.id, (await storeAsset(Buffer.from(a.data, "base64"), { kind, originalName: a.name, userId: null })).id);
    }
    const base = moveThemeAssets(settled.tokens, places);
    // Their names begin with the theme's id, so nobody else has them.
    const components = file.components.map((c) => customComponentInputSchema.parse(c));
    if (components.length) await db.componentDefinition.createMany({ data: components.map((c) => ({ ...c, args: json(c.args), createdById: made.createdById })), skipDuplicates: true });
    const origin = themeOrigin(file, { source: "bundled", sha256, trust: "official" }, { fonts: asWritten.fonts.custom, base, todo: settled.todo });
    const tokens = json({ ...base, ...(own.labels && { labels: own.labels }) });
    const row = await db.theme.create({ data: { name: file.name, description: file.description, draft: tokens, origin: json(origin), isDefault: i === 0, ...made } });
    const version = await db.themeVersion.create({ data: { themeId: row.id, number: 1, tokens, note: "First version", origin: json(settledOrigin(origin)), ...made } });
    await db.theme.update({ where: { id: row.id }, data: { latestVersionId: version.id } });
  }
}

// ── Themes from before they had versions ──

/**
 * Up to 0.1.0-beta.11, a theme that started from one that comes with Flawtrail
 * didn't say so. This is the SHA-256 of the values each had then, in all of
 * those releases the same. They are version 1.0.0 now.
 */
const UNMARKED: Record<string, string> = {
  "a8c39e0fe5b328e5909f6779c19f684373716e4888dd6340b19bde65fac91d97": "nordic",
  "c52a2994911370ac9f954d96cbd8a67a753eddb3a3c5a4dad375b0ce009bc804": "corporate",
  "6225d72cc3c1541ebe715e96071223356245de70db281d9e1210bc5195e1244d": "editorial",
  "5fb4f1887bc14f5000d964688ad975eb9c2ac6ecb63dac09be2c4d9e45288a3f": "technical",
  "0448815375d8ba338a34e22986ba2fa48edfe25cad68ad5c76b8b2a649335e9a": "assurance",
  "cca5a841a6a812f1153ddb2f5709745fa54322d0342a51ff91ab75ac3d066b61": "fathom",
  "a0ed4f25ea06726badba21a133b1ea1f6943fe842a1b2d30f9cfe5aaf1d57390": "perimeter",
  "dec3eb97f2739f6a305b292e40eef180fc87e2563d121d6fa8d745c519386c85": "flawtrail",
};

const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v;
/** The values as a hash. The company's name isn't the theme's. */
export function valuesHash(tokens: unknown): string {
  const { identity, ...rest } = structuredClone(tokens) as { identity?: { companyName?: string } };
  delete identity?.companyName;
  return createHash("sha256").update(JSON.stringify(sorted({ identity, ...rest }))).digest("hex");
}

/**
 * Notes where themes are from that began as exactly one of ours, so they get
 * its updates too. Whatever was changed in them since is a change made here,
 * which an update leaves alone. No version is added and no value changes, so
 * every report looks as it did. A theme that began in any other way is left
 * as it is. Safe to run on every start. Returns how many were noted.
 */
export async function markShippedThemes(prisma: PrismaClient): Promise<number> {
  const unmarked = { origin: { equals: Prisma.DbNull } };
  if (!(await prisma.theme.count({ where: unmarked }))) return 0;
  const shipped = await shippedThemes();
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flawtrail-setup'))`;
      let marked = 0;
      for (const { id } of await tx.theme.findMany({ where: unmarked, select: { id: true } })) {
        const first = await tx.themeVersion.findUnique({ where: { themeId_number: { themeId: id, number: 1 } }, select: { tokens: true } });
        const from = first && shipped.find((t) => t.theme.id === UNMARKED[valuesHash(first.tokens)]);
        if (!from) continue;
        const release = from.versions.at(-1)!;
        const origin: ThemeOrigin = themeOrigin({ ...from.theme, version: release.version, minFlawtrail: undefined, assets: [] }, { source: "bundled", sha256: release.sha256, trust: "official" }, { fonts: [], base: parseThemeTokens(first.tokens), todo: [] });
        marked += (await tx.theme.updateMany({ where: { id, ...unmarked }, data: { origin: json(origin) } })).count;
        // Going back to one of these has to keep the theme what it is.
        await tx.themeVersion.updateMany({ where: { themeId: id, ...unmarked }, data: { origin: json(origin) } });
      }
      return marked;
    },
    { timeout: 60_000, maxWait: 60_000 },
  );
}
