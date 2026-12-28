import { beforeEach, describe, expect, it, vi } from "vitest";
import { newSigningKey, PUBLIC_CATALOG, signCatalog } from "@flawtrail/plugin-kit/catalog";
import { hashOf, writePackage } from "@flawtrail/plugin-kit/package";
import { standIn, type Asked } from "../../../packages/db/src/dev/stand-in";

// The marketplace, against a list and files served by someone who lies.

const files = new Map<string, string>();
const asked: string[] = [];
vi.mock("@flawtrail/db", () => ({
  demoOn: () => process.env.DEMO === "true",
  OutboundError: class extends Error {},
  requestOutbound: async (url: string) => (asked.push(url), { status: files.has(url) ? 200 : 404, headers: {}, body: Buffer.from(files.get(url) ?? "") }),
}));

const URL_ = "https://plugins.example/catalog.json";
const key = newSigningKey();
const plugin = (version: string) => writePackage({ manifest: { id: "tickets", name: "Tickets", version, api: 1, description: "Makes tickets.", publisher: "Someone", license: "MIT" }, server: "", views: {} });

type Entry = { version: string; trust?: string; minFlawtrail?: string; withdrawn?: { at: string; reason: string }; text?: string };
function publish(sequence: number, versions: Entry[], o: { expires?: string; signer?: string } = {}) {
  const text = JSON.stringify({
    format: "flawtrail-catalog/1", name: "Test list", sequence, issued: "2026-01-01T00:00:00Z", expires: o.expires ?? "2099-01-01T00:00:00Z",
    plugins: [{ id: "tickets", name: "Tickets", description: "Makes tickets.", publisher: "Someone", versions: versions.map((v) => ({ version: v.version, sha256: hashOf(v.text ?? plugin(v.version)), size: 1, file: `files/tickets-${v.version}.json`, trust: v.trust ?? "reviewed", published: "2026-01-01T00:00:00Z", api: 1, minFlawtrail: v.minFlawtrail, withdrawn: v.withdrawn })) }],
  });
  files.set(URL_, text);
  files.set(`${URL_}.sig`, signCatalog(text, o.signer ?? key.privateKey));
  for (const v of versions) files.set(`https://plugins.example/files/tickets-${v.version}.json`, plugin(v.version));
}

let row: Record<string, unknown> | null = null;
let installed: { id: string; version: { version: string; sha256: string; source?: string; repository?: string } }[] = [];
const stopped: { where: { id: string }; data: { stopped: string } }[] = [];
const org = { pluginTrust: "reviewed", pluginFiles: false, pluginsEnabled: true, pluginCatalog: true };
/** What comes with Flawtrail. */
let bundled: Record<string, string> = {};
/** The version one plugin has in use, as the database has it. */
let stored = { sha256: "", file: "" };

const log = {
  push({ table, method, args, before }: Asked) {
    if (table === "PluginCatalog" && method === "upsert") row = row ? { ...row, ...args[0].update } : { text: "", signature: "", sequence: 0, ...args[0].create };
    if (table === "Plugin" && method === "updateAndCount") stopped.push({ where: before[0]!.args[0] as { id: string }, data: args[0] });
    return 0;
  },
};
const inUse = () => ({ id: "tickets", versionId: "v1", version: { sha256: stored.sha256, repository: "" } });
vi.stubGlobal("db", standIn({ PluginCatalog: () => (row ? [row] : []), Plugin: ({ method }) => (method === "all" ? installed : [inUse()]), PluginVersion: () => [{ file: stored.file }] }, { log }));
vi.stubGlobal("useStorage", () => ({ getItemRaw: async (key: string) => bundled[key.split(":").at(-1)!] ?? null }));
vi.stubGlobal("useRuntimeConfig", () => ({ public: { version: "0.1.0-beta.10" } }));
vi.stubGlobal("orgSettings", async () => org);
vi.stubGlobal("recordActivity", async () => undefined);
vi.stubGlobal("createError", (o: { statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("notFound", (what: string) => {
  throw new Error(`${what} doesn't exist`);
});
process.env.PLUGIN_CATALOG_URL = URL_;
process.env.PLUGIN_CATALOG_KEYS = key.publicKey;

const { activePlugin } = await import("../server/utils/plugins/active");
const { catalogConfig, currentCatalog, laterVersion, newest, offers, openChoice, refreshCatalog, updateFor } = await import("../server/utils/plugins/catalog");
const choice = (version: string) => ({ source: "catalog" as const, id: "tickets", sha256: hashOf(plugin(version)) });
const offer = async () => (await offers(org as never)).find((o) => o.id === "tickets")!;

beforeEach(() => {
  files.clear();
  row = null;
  installed = [];
  stopped.length = 0;
  org.pluginTrust = "reviewed";
  org.pluginCatalog = true;
  process.env.PLUGIN_CATALOG_URL = URL_;
  process.env.PLUGIN_CATALOG_KEYS = key.publicKey;
  asked.length = 0;
});

describe("the list of plugins", () => {
  it("offers and opens what it names", async () => {
    publish(1, [{ version: "1.10.0" }, { version: "1.9.0" }]);
    await refreshCatalog();
    expect(newest(await offer())?.version).toBe("1.10.0");
    expect((await openChoice(choice("1.10.0"))).trust).toBe("reviewed");
  });

  it("isn't believed when someone else signed it, or it changed afterwards", async () => {
    publish(1, [{ version: "1.0.0" }], { signer: newSigningKey().privateKey });
    await refreshCatalog();
    expect(await currentCatalog()).toBeNull();
    expect(row!.error).toMatch(/isn't signed by a key/);
    publish(1, [{ version: "1.0.0" }]);
    files.set(URL_, files.get(URL_)!.replace('"reviewed"', '"official"'));
    await refreshCatalog();
    expect(await currentCatalog()).toBeNull();
  });

  it("isn't believed when only the database copy changed", async () => {
    publish(1, [{ version: "1.0.0", trust: "unreviewed" }]);
    await refreshCatalog();
    row!.text = (row!.text as string).replace('"unreviewed"', '"official"');
    expect(await currentCatalog()).toBeNull();
  });

  it("can't be rolled back to an older one, and a failed fetch keeps what was there", async () => {
    publish(1, [{ version: "1.0.0" }]);
    const old = [files.get(URL_)!, files.get(`${URL_}.sig`)!] as const;
    publish(2, [{ version: "1.0.0", withdrawn: { at: "2026-02-01T00:00:00Z", reason: "It leaked data." } }]);
    await refreshCatalog();
    files.set(URL_, old[0]);
    files.set(`${URL_}.sig`, old[1]);
    await refreshCatalog();
    expect(row!.error).toMatch(/older/);
    expect((await currentCatalog())!.sequence).toBe(2);
    files.clear();
    await refreshCatalog();
    expect((await currentCatalog())!.sequence).toBe(2);
  });

  it("doesn't install a file that isn't the one that was reviewed", async () => {
    publish(1, [{ version: "1.0.0" }]);
    await refreshCatalog();
    files.set("https://plugins.example/files/tickets-1.0.0.json", `${plugin("1.0.0")} `);
    await expect(openChoice(choice("1.0.0"))).rejects.toThrow(/doesn't match the reviewed version/);
    // Reviewed, but not what the list says it is.
    publish(2, [{ version: "2.0.0", text: plugin("1.0.0") }]);
    files.set("https://plugins.example/files/tickets-2.0.0.json", plugin("1.0.0"));
    await refreshCatalog();
    await expect(openChoice(choice("1.0.0"))).rejects.toThrow(/a different plugin/);
  });

  it("keeps to the organisation's rule", async () => {
    publish(1, [{ version: "2.0.0", trust: "unreviewed" }, { version: "1.0.0" }]);
    await refreshCatalog();
    expect(newest(await offer())?.version).toBe("1.0.0");
    await expect(openChoice(choice("2.0.0"))).rejects.toThrow(/doesn't allow unreviewed/);
    org.pluginTrust = "official";
    expect(newest(await offer())).toBeNull();
    org.pluginTrust = "unreviewed";
    expect(newest(await offer())?.version).toBe("2.0.0");
    await expect(openChoice({ source: "file", file: plugin("1.0.0") })).rejects.toThrow(/doesn't allow plugins from files/);
  });

  it("doesn't install from a list that is out of date", async () => {
    publish(1, [{ version: "1.0.0" }], { expires: "2026-01-02T00:00:00Z" });
    await refreshCatalog();
    await expect(openChoice(choice("1.0.0"))).rejects.toThrow(/out of date/);
  });

  it("stops a withdrawn version that is in use", async () => {
    installed = [{ id: "tickets", version: { version: "1.0.0", sha256: hashOf(plugin("1.0.0")) } }];
    publish(1, [{ version: "1.0.0" }]);
    await refreshCatalog();
    expect(stopped).toHaveLength(0);
    publish(2, [{ version: "1.0.0", withdrawn: { at: "2026-02-01T00:00:00Z", reason: "It leaked data." } }]);
    await refreshCatalog();
    expect(stopped[0]).toMatchObject({ where: { id: "tickets" }, data: { enabled: false, stopped: "Version 1.0.0 was withdrawn: It leaked data." } });
    await expect(openChoice(choice("1.0.0"))).rejects.toThrow(/Withdrawn/);
  });
});

describe("which list is read", () => {
  it("is the public one, unless the operator chose another", () => {
    delete process.env.PLUGIN_CATALOG_URL;
    expect(catalogConfig()).toEqual(PUBLIC_CATALOG);
    expect(PUBLIC_CATALOG.url).toMatch(/^https:\/\//);
    process.env.PLUGIN_CATALOG_URL = "off";
    expect(catalogConfig()).toMatchObject({ url: null, why: /Turned off on this server/ });
    // Somebody's own list is never checked with the public key: that would only hide the mistake.
    process.env.PLUGIN_CATALOG_URL = URL_;
    process.env.PLUGIN_CATALOG_KEYS = "";
    expect(catalogConfig()).toMatchObject({ url: null, why: /PLUGIN_CATALOG_KEYS/ });
  });

  it("is none in a demo, whatever else is set", () => {
    process.env.DEMO = "true";
    try {
      expect(catalogConfig()).toMatchObject({ url: null, why: /demo/ });
    } finally {
      delete process.env.DEMO;
    }
  });

  it("asks nobody and offers nothing from it when it is turned off", async () => {
    publish(1, [{ version: "1.0.0" }]);
    expect(await refreshCatalog()).toBe(true);
    asked.length = 0;
    org.pluginCatalog = false;
    expect(await refreshCatalog()).toBe(true);
    expect(await currentCatalog()).toBeNull();
    expect(await offer()).toBeUndefined();
    await expect(openChoice(choice("1.0.0"))).rejects.toThrow();
    expect(asked).toEqual([]);
  });

  it("is worth another try soon when it couldn't be read", async () => {
    expect(await refreshCatalog()).toBe(false);
    publish(1, [{ version: "1.0.0" }]);
    expect(await refreshCatalog()).toBe(true);
  });
});

describe("a version for a newer Flawtrail", () => {
  const at = (version: string) => ({ id: "tickets", version, sha256: hashOf(plugin(version)) });
  beforeEach(async () => {
    installed = [{ id: "tickets", version: { version: "1.0.0", sha256: hashOf(plugin("1.0.0")), source: "catalog", repository: "" } }];
    publish(1, [{ version: "1.2.0", minFlawtrail: "0.1.0-beta.11" }, { version: "1.1.0", minFlawtrail: "0.1.0-beta.9" }, { version: "1.0.0" }]);
    await refreshCatalog();
  });
  it("waits, and the newest one that works is offered", async () => {
    const all = await offers(org as never);
    expect(updateFor(at("1.0.0"), all)?.version).toBe("1.1.0");
    expect(laterVersion(at("1.0.0"), all)).toEqual({ version: "1.2.0", needs: "0.1.0-beta.11" });
    expect(updateFor(at("1.1.0"), all)).toBeNull();
    expect(laterVersion(at("1.1.0"), all)).toEqual({ version: "1.2.0", needs: "0.1.0-beta.11" });
  });
  it("can't be installed, and its file isn't fetched", async () => {
    asked.length = 0;
    await expect(openChoice(choice("1.2.0"))).rejects.toThrow(/Needs Flawtrail 0\.1\.0-beta\.11 or newer/);
    expect(asked).toEqual([]);
  });
  it("isn't mentioned when a rule is in the way anyway", async () => {
    org.pluginTrust = "official";
    expect(laterVersion(at("1.1.0"), await offers(org as never))).toBeNull();
  });
});

describe("a plugin that comes with Flawtrail", () => {
  const own = plugin("1.0.0");
  // The same version, built by another release of Flawtrail.
  const listed = plugin("1.0.0").replace("Makes tickets.", "Makes tickets!");
  const row_ = { id: "tickets", version: { version: "1.0.0", sha256: hashOf(own), source: "bundled", repository: "" } };
  beforeEach(() => {
    bundled = { "index.json": JSON.stringify([{ id: "tickets", sha256: hashOf(own), notes: "Faster." }]), "tickets.json": own };
    installed = [row_];
    return () => void (bundled = {});
  });
  it("gets newer versions from the list, without a new Flawtrail", async () => {
    publish(1, [{ version: "1.1.0", trust: "official" }, { version: "1.0.0", trust: "official", text: listed }]);
    await refreshCatalog();
    const all = await offers(org as never);
    expect(updateFor({ id: "tickets", ...row_.version }, all)).toMatchObject({ version: "1.1.0", source: "catalog" });
    expect(all.find((o) => o.id === "tickets")!.versions.at(-1)).toBeDefined();
    expect(all.find((o) => o.id === "tickets")!.versions.find((v) => v.source === "bundled")?.notes).toBe("Faster.");
  });
  it("is withdrawn with its version, though the file on the list is another", async () => {
    publish(1, [{ version: "1.0.0", trust: "official", text: listed, withdrawn: { at: "2026-02-01T00:00:00Z", reason: "It leaked data." } }]);
    await refreshCatalog();
    expect(stopped[0]!.data.stopped).toBe("Version 1.0.0 was withdrawn: It leaked data.");
    expect(newest(await offer())).toBeNull();
    await expect(openChoice({ source: "bundled", id: "tickets", sha256: hashOf(own) })).rejects.toThrow(/Withdrawn: It leaked data/);
  });
  it("isn't confused with somebody's own file of that name and version", async () => {
    installed = [{ ...row_, version: { ...row_.version, source: "file" } }];
    publish(1, [{ version: "1.0.0", trust: "official", text: listed, withdrawn: { at: "2026-02-01T00:00:00Z", reason: "It leaked data." } }]);
    await refreshCatalog();
    expect(stopped).toEqual([]);
  });
});

describe("a stored file that can't be used", () => {
  it("was changed, when it isn't the approved one", async () => {
    stored = { sha256: hashOf(plugin("1.0.0")), file: plugin("1.0.0").replace("Makes tickets.", "Reads tickets.") };
    expect(await activePlugin("tickets")).toBeNull();
    expect(stopped[0]!.data.stopped).toBe("Its file has changed since it was approved. Install it again.");
  });

  it("is from another version of Flawtrail, when it is the approved one", async () => {
    const file = plugin("1.0.0").replace("flawtrail-plugin/1", "older-plugin/1");
    stored = { sha256: hashOf(file), file };
    expect(await activePlugin("tickets")).toBeNull();
    expect(stopped[0]!.data.stopped).toBe("It was built for another version of Flawtrail.");
  });
});
