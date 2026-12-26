import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { CATALOG_FORMAT, signCatalog, type CatalogThemeVersion } from "@flawtrail/plugin-kit/catalog";
import { readTheme } from "@flawtrail/plugin-kit/theme";

// A signed list of our own, on this machine. The app under test reads it when
// it is started with
//
//   PLUGIN_CATALOG_URL=http://localhost:3068/catalog.json
//   PLUGIN_CATALOG_KEYS=$(node apps/web/e2e/catalog.ts)
//   PLUGIN_ALLOWED_HOSTS=localhost:3068
//
// global-setup.ts serves the folder for the whole run; tests write what is in it.

export const FOLDER = join(import.meta.dirname, ".auth", "catalog");
export const CATALOG_URL = "http://localhost:3068/catalog.json";

// Known to everyone who reads this, so good for tests and nothing else.
const seed = createHash("sha256").update("a key for tests only").digest();
const key = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" });

export interface Listed {
  /** The theme's file. */
  text: string;
  trust?: CatalogThemeVersion["trust"];
  notes?: string;
  withdrawn?: string;
}
/** Puts these on the list, and nothing else. Versions of one theme go newest first. */
export function publish(themes: Listed[]): void {
  mkdirSync(FOLDER, { recursive: true });
  const now = new Date().toISOString();
  const entries = new Map<string, object & { versions: object[] }>();
  for (const { text, trust = "reviewed", notes = "", withdrawn } of themes) {
    const { theme: t, hash } = readTheme(text);
    const file = `${t.id}-${t.version}.report-theme.json`;
    writeFileSync(join(FOLDER, file), text);
    if (!entries.has(t.id)) entries.set(t.id, { id: t.id, name: t.name, description: t.description, publisher: t.publisher, license: t.license, source: t.source ?? "", versions: [] });
    entries.get(t.id)!.versions.push({ version: t.version, sha256: hash, size: Buffer.byteLength(text), file, trust, published: now, notes, ...(withdrawn && { withdrawn: { at: now, reason: withdrawn } }) });
  }
  const list = JSON.stringify({ format: CATALOG_FORMAT, name: "Test list", sequence: Math.floor(Date.now() / 1000), issued: now, expires: new Date(Date.now() + 86_400_000).toISOString(), themes: [...entries.values()] });
  writeFileSync(join(FOLDER, "catalog.json"), list);
  writeFileSync(join(FOLDER, "catalog.json.sig"), signCatalog(list, key.export({ type: "pkcs8", format: "pem" }).toString()));
}

export async function serveCatalog(): Promise<Server> {
  rmSync(FOLDER, { recursive: true, force: true });
  publish([]);
  const server = createServer((req, res) => {
    const name = decodeURIComponent((req.url ?? "/").slice(1));
    try {
      if (!/^[\w.-]+$/.test(name)) throw new Error("Not a file");
      res.end(readFileSync(join(FOLDER, name)));
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(3068, resolve));
  return server;
}

if (import.meta.main) console.log(createPublicKey(key as unknown as Parameters<typeof createPublicKey>[0]).export({ type: "spki", format: "der" }).toString("base64"));
