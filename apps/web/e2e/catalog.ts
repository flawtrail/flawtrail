import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { parseCatalog, signCatalog, type Trust } from "@flawtrail/plugin-kit/catalog";
import { emptyCatalog, listFile, nextIssue } from "@flawtrail/plugin-kit/listing";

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
  /** The file of the plugin or the theme. */
  text: string;
  trust?: Trust;
  notes?: string;
  withdrawn?: string;
}
/** Puts these on the list, and nothing else. */
export function publish(files: Listed[]): void {
  mkdirSync(FOLDER, { recursive: true });
  // Newer than every list before it, also those of an earlier run.
  const c = { ...emptyCatalog("Test list"), sequence: Math.floor(Date.now() / 1000) };
  for (const [i, { text, trust = "reviewed", notes, withdrawn }] of files.entries()) {
    const file = `file-${i}.json`;
    writeFileSync(join(FOLDER, file), text);
    const { id, version } = listFile(c, text, { file, trust, notes });
    if (withdrawn) [...c.plugins, ...c.themes].find((x) => x.id === id)!.versions.find((v) => v.version === version)!.withdrawn = { at: new Date().toISOString(), reason: withdrawn };
  }
  const list = nextIssue(parseCatalog(JSON.stringify(c)), 1);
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
