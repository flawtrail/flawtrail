import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { customComponentInputSchema, moveThemeAssets, parseThemeTokens, settledOrigin, settleTheme, themeOrigin, type ThemeTokens } from "@flawtrail/core";
import { buildThemes, type BuiltTheme } from "@flawtrail/plugin-kit/theme-folder";
import type { Db } from "../client";
import { addAll, json, there } from "../query";
import { storeAsset } from "../storage";
import { SetupError } from "./error";

// The report themes that come with Flawtrail. A new installation gets them with
// where they are from, so it is offered their updates.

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
export async function addShippedThemes(db: Db, { own = {}, ...made }: Starter): Promise<void> {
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
    await addAll(db, "ComponentDefinition", components.map((c) => ({ ...c, args: json(c.args), createdById: made.createdById })), { skip: true });
    const origin = themeOrigin(file, { source: "bundled", sha256, trust: "official" }, { fonts: asWritten.fonts.custom, base, todo: settled.todo });
    const tokens = json({ ...base, ...(own.labels && { labels: own.labels }) });
    const row = await db.Theme.create({ name: file.name, description: file.description, draft: tokens, origin: json(origin), isDefault: i === 0, ...made });
    const version = await db.ThemeVersion.create({ themeId: row.id, number: 1, tokens, note: "First version", origin: json(settledOrigin(origin)), ...made });
    there(await db.Theme.where({ id: row.id }).updateFirst({ latestVersionId: version.id }));
  }
}
