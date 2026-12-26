import { beforeEach, describe, expect, it, vi } from "vitest";
import { newSigningKey, signCatalog } from "@flawtrail/plugin-kit/catalog";
import { hashOf, writePackage } from "@flawtrail/plugin-kit/package";

// The marketplace, against a list and files served by someone who lies.

const files = new Map<string, string>();
vi.mock("@flawtrail/db", () => ({
  OutboundError: class extends Error {},
  requestOutbound: async (url: string) => ({ status: files.has(url) ? 200 : 404, headers: {}, body: Buffer.from(files.get(url) ?? "") }),
}));

const URL_ = "https://plugins.example/catalog.json";
const key = newSigningKey();
const plugin = (version: string) => writePackage({ manifest: { id: "tickets", name: "Tickets", version, api: 1, description: "Makes tickets.", publisher: "Someone", license: "MIT" }, server: "", views: {} });

type Entry = { version: string; trust?: string; withdrawn?: { at: string; reason: string }; text?: string };
function publish(sequence: number, versions: Entry[], o: { expires?: string; signer?: string } = {}) {
  const text = JSON.stringify({
    format: "flawtrail-catalog/1", name: "Test list", sequence, issued: "2026-01-01T00:00:00Z", expires: o.expires ?? "2099-01-01T00:00:00Z",
    plugins: [{ id: "tickets", name: "Tickets", description: "Makes tickets.", publisher: "Someone", versions: versions.map((v) => ({ version: v.version, sha256: hashOf(v.text ?? plugin(v.version)), size: 1, file: `files/tickets-${v.version}.json`, trust: v.trust ?? "reviewed", published: "2026-01-01T00:00:00Z", api: 1, withdrawn: v.withdrawn })) }],
  });
  files.set(URL_, text);
  files.set(`${URL_}.sig`, signCatalog(text, o.signer ?? key.privateKey));
  for (const v of versions) files.set(`https://plugins.example/files/tickets-${v.version}.json`, plugin(v.version));
}

let row: Record<string, unknown> | null = null;
let installed: { id: string; version: { version: string; sha256: string } }[] = [];
const stopped: { where: { id: string }; data: { stopped: string } }[] = [];
const org = { pluginTrust: "reviewed", pluginFiles: false, pluginsEnabled: true };
/** The version one plugin has in use, as the database has it. */
let stored = { sha256: "", file: "" };

vi.stubGlobal("prisma", {
  pluginCatalog: { findUnique: async () => row, upsert: async (o: { create: object; update: object }) => void (row = row ? { ...row, ...o.update } : { text: "", signature: "", sequence: 0, ...o.create }) },
  plugin: { findMany: async () => installed, findUnique: async () => ({ id: "tickets", versionId: "v1", version: { sha256: stored.sha256, repository: "" } }), updateMany: async (o: (typeof stopped)[number]) => (stopped.push(o), { count: 1 }) },
  pluginVersion: { findUnique: async () => ({ file: stored.file }) },
  job: { deleteMany: async () => undefined },
  pluginRepository: { findMany: async () => [] },
});
vi.stubGlobal("useStorage", () => ({ getItemRaw: async () => null }));
vi.stubGlobal("orgSettings", async () => org);
vi.stubGlobal("recordActivity", async () => undefined);
vi.stubGlobal("createError", (o: { statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("notFound", (what: string) => {
  throw new Error(`${what} doesn't exist`);
});
process.env.PLUGIN_CATALOG_URL = URL_;
process.env.PLUGIN_CATALOG_KEYS = key.publicKey;

const { activePlugin } = await import("../server/utils/plugins/active");
const { currentCatalog, newest, offers, openChoice, refreshCatalog } = await import("../server/utils/plugins/catalog");
const choice = (version: string) => ({ source: "catalog" as const, id: "tickets", sha256: hashOf(plugin(version)) });
const offer = async () => (await offers(org as never)).find((o) => o.id === "tickets")!;

beforeEach(() => {
  files.clear();
  row = null;
  installed = [];
  stopped.length = 0;
  org.pluginTrust = "reviewed";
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
    await expect(openChoice(choice("1.0.0"))).rejects.toThrow(/isn't the one that was reviewed/);
    // Reviewed, but not what the list says it is.
    publish(2, [{ version: "2.0.0", text: plugin("1.0.0") }]);
    files.set("https://plugins.example/files/tickets-2.0.0.json", plugin("1.0.0"));
    await refreshCatalog();
    await expect(openChoice(choice("1.0.0"))).rejects.toThrow(/another plugin/);
  });

  it("keeps to the organisation's rule", async () => {
    publish(1, [{ version: "2.0.0", trust: "unreviewed" }, { version: "1.0.0" }]);
    await refreshCatalog();
    expect(newest(await offer())?.version).toBe("1.0.0");
    await expect(openChoice(choice("2.0.0"))).rejects.toThrow(/doesn't install unreviewed/);
    org.pluginTrust = "official";
    expect(newest(await offer())).toBeNull();
    org.pluginTrust = "unreviewed";
    expect(newest(await offer())?.version).toBe("2.0.0");
    await expect(openChoice({ source: "file", file: plugin("1.0.0") })).rejects.toThrow(/doesn't install plugins from files/);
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

describe("a stored file that can't be used", () => {
  it("was changed, when it isn't the approved one", async () => {
    stored = { sha256: hashOf(plugin("1.0.0")), file: plugin("1.0.0").replace("Makes tickets.", "Reads tickets.") };
    expect(await activePlugin("tickets")).toBeNull();
    expect(stopped[0]!.data.stopped).toBe("Its file isn't the one that was approved. Install it again.");
  });

  it("is from another version of Flawtrail, when it is the approved one", async () => {
    const file = plugin("1.0.0").replace("flawtrail-plugin/1", "older-plugin/1");
    stored = { sha256: hashOf(file), file };
    expect(await activePlugin("tickets")).toBeNull();
    expect(stopped[0]!.data.stopped).toBe("It was made for another version of Flawtrail.");
  });
});
