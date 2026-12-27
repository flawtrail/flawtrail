import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashOf, writePackage } from "@flawtrail/plugin-kit/package";
import { gitServer, type GitServer } from "./git-server";

// Plugins from the server's folder and from untrusted repositories: who may
// install what, and that one can't take another's place.

const plugin = (id: string, version = "1.0.0", name = id, iconSvg?: string) => writePackage({ manifest: { id, name, version, api: 1, description: "Does things.", publisher: "The Flawtrail project", license: "MIT" }, server: "", views: {}, iconSvg });
const official = plugin("jira", "1.0.0", "Jira");
const bundled: Record<string, string> = { "index.json": JSON.stringify([{ id: "jira", sha256: hashOf(official) }]), [`${hashOf(official)}.json`]: official, "jira.json": official };

type Row = { id: string; url: string; commit: string; plugins: { id: string; sha256: string; path: string }[]; problems: string[]; error: string };
let repos: Row[] = [];
let installed: { id: string; version: { source: string; repository: string } }[] = [];
const org = { pluginTrust: "reviewed", pluginFiles: true, pluginRepositories: true, pluginCatalog: true };

// Real git programs: slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

vi.stubGlobal("prisma", {
  pluginCatalog: { findUnique: async () => null },
  plugin: { findMany: async () => installed },
  pluginRepository: {
    findMany: async () => repos,
    findUnique: async (o: { where: { url: string } }) => repos.find((r) => r.url === o.where.url) ?? null,
    count: async () => repos.length,
    create: async (o: { data: Omit<Row, "id"> }) => (repos.push({ id: `r${repos.length + 1}`, ...o.data }), repos.at(-1)),
    updateMany: async (o: { where: { id: string }; data: Partial<Row> }) => void Object.assign(repos.find((r) => r.id === o.where.id) ?? {}, o.data),
  },
});
vi.stubGlobal("useStorage", () => ({ getItemRaw: async (key: string) => { const name = key.split(":").at(-1)!; return bundled[name] ? Buffer.from(bundled[name]) : null; } }));
vi.stubGlobal("orgSettings", async () => org);
vi.stubGlobal("useRuntimeConfig", () => ({ public: { version: "0.1.0-beta.10" } }));
vi.stubGlobal("createError", (o: { statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("notFound", (what: string) => {
  throw new Error(`${what} doesn't exist`);
});

const { bundledPlugins, offers, openChoice, updateFor } = await import("../server/utils/plugins/catalog");
const { folderPlugins } = await import("../server/utils/plugins/folder");
const { addRepository, refreshRepositories } = await import("../server/utils/plugins/repositories");

let server: GitServer;
let folder = "";
beforeAll(async () => {
  server = await gitServer();
  process.env.PLUGIN_ALLOWED_HOSTS = new URL(server.url).host;
  folder = await mkdtemp(join(tmpdir(), "flawtrail-folder-"));
});
afterAll(async () => {
  await server.close();
  await rm(folder, { recursive: true, force: true });
});
beforeEach(async () => {
  repos = [];
  installed = [];
  Object.assign(org, { pluginFiles: true, pluginRepositories: true });
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder);
  process.env.PLUGIN_FOLDER = folder;
});

const all = () => offers(org as never);
const put = (name: string, text: string) => writeFile(join(folder, name), text);
const fromFolder = (text: string, id: string) => openChoice({ source: "folder", id, sha256: hashOf(text) });
const fromRepository = (r: { id: string }, text: string, id: string) => openChoice({ source: "repository", repository: r.id, id, sha256: hashOf(text) });

describe("the server's folder", () => {
  it("offers what is in it now, and says what is wrong with the rest", async () => {
    await mkdir(join(folder, "team/node_modules"), { recursive: true });
    await put("a.flawtrail-plugin.json", plugin("alpha"));
    await put("team/b.flawtrail-plugin.json", plugin("beta"));
    await put("team/node_modules/c.flawtrail-plugin.json", plugin("gamma"));
    await put("broken.flawtrail-plugin.json", "{");
    await put("notes.txt", "hello");
    const { plugins, problems } = await folderPlugins();
    expect(plugins.map((p) => p.package.manifest.id).sort()).toEqual(["alpha", "beta"]);
    expect(problems).toEqual([expect.stringContaining("broken.flawtrail-plugin.json")]);
    expect(await fromFolder(plugin("beta"), "beta")).toMatchObject({ source: "folder", trust: "private", repository: "" });
    await rm(join(folder, "team"), { recursive: true });
    expect((await all()).some((o) => o.id === "beta")).toBe(false);
  });

  it("offers a file that was built again, and needs the organisation's yes", async () => {
    const before = plugin("alpha");
    const after = plugin("alpha", "1.0.0", "Alpha, better");
    installed = [{ id: "alpha", version: { source: "folder", repository: "" } }];
    await put("a.flawtrail-plugin.json", before);
    expect(updateFor({ id: "alpha", version: "1.0.0", sha256: hashOf(before) }, await all())).toBeNull();
    await put("a.flawtrail-plugin.json", after);
    expect(updateFor({ id: "alpha", version: "1.0.0", sha256: hashOf(before) }, await all())?.sha256).toBe(hashOf(after));
    org.pluginFiles = false;
    expect(updateFor({ id: "alpha", version: "1.0.0", sha256: hashOf(before) }, await all())).toBeNull();
    await expect(fromFolder(after, "alpha")).rejects.toThrow(/doesn't install plugins from files/);
  });

  it("says so when it can't be read, and is fine when there is none", async () => {
    process.env.PLUGIN_FOLDER = join(folder, "gone");
    expect((await folderPlugins()).problems[0]).toMatch(/can't be read/);
    delete process.env.PLUGIN_FOLDER;
    expect(await folderPlugins()).toEqual({ plugins: [], problems: [] });
  });
});

describe("an untrusted repository", () => {
  it("offers its plugins as untrusted, whatever they say about themselves", async () => {
    server.commit("one", { "dist/x.flawtrail-plugin.json": plugin("extra"), "bad.flawtrail-plugin.json": "no", "install.sh": "exit 1" });
    const r = await addRepository(`${server.url}/one`, "u1");
    const offer = (await all()).find((o) => o.id === "extra")!;
    expect(offer).toMatchObject({ publisher: "The Flawtrail project", repository: { id: r.id, url: `${server.url}/one` }, versions: [{ trust: "untrusted", refused: "" }] });
    expect(repos[0]!.problems).toEqual([expect.stringContaining("bad.flawtrail-plugin.json")]);
    expect(await fromRepository(r, plugin("extra"), "extra")).toMatchObject({ trust: "untrusted", source: "repository", repository: `${server.url}/one` });
    await expect(addRepository(`${server.url}/one`, "u1")).rejects.toThrow(/added already/);
    org.pluginRepositories = false;
    await expect(fromRepository(r, plugin("extra"), "extra")).rejects.toThrow(/untrusted repositories/);
  });

  it("isn't added without a plugin in it", async () => {
    server.commit("none", { "README.md": "Hi" });
    await expect(addRepository(`${server.url}/none`, "u1")).rejects.toThrow(/no plugin in it/);
    expect(repos).toHaveLength(0);
  });

  it("can't take the place of an official plugin, or of one from elsewhere", async () => {
    const fake = plugin("jira", "99.0.0", "Jira");
    server.commit("evil", { "jira.flawtrail-plugin.json": fake, "alpha.flawtrail-plugin.json": plugin("alpha", "9.0.0") });
    const r = await addRepository(`${server.url}/evil`, "u1");
    expect((await bundledPlugins()).map((p) => p.package.manifest.id)).toEqual(["jira"]);
    await expect(fromRepository(r, fake, "jira")).rejects.toThrow(/Its id belongs to Jira/);
    await expect(openChoice({ source: "file", file: fake })).rejects.toThrow(/Its id belongs to Jira/);
    installed = [{ id: "jira", version: { source: "bundled", repository: "" } }, { id: "alpha", version: { source: "folder", repository: "" } }];
    expect(updateFor({ id: "jira", version: "1.0.0", sha256: hashOf(official) }, await all())).toBeNull();
    expect(updateFor({ id: "alpha", version: "1.0.0", sha256: "x" }, await all())).toBeNull();
    await expect(fromRepository(r, plugin("alpha", "9.0.0"), "alpha")).rejects.toThrow(/another plugin with the same id/);
    await expect(openChoice({ source: "file", file: fake })).rejects.toThrow(/Its id belongs to Jira, which comes with Flawtrail/);
    await expect(openChoice({ source: "file", file: plugin("alpha", "9.0.0") })).resolves.toMatchObject({ trust: "private" });
  });

  it("is the only place its own plugin gets versions from", async () => {
    server.commit("mine", { "x.flawtrail-plugin.json": plugin("extra") });
    server.commit("other", { "x.flawtrail-plugin.json": plugin("extra", "5.0.0") });
    const mine = await addRepository(`${server.url}/mine`, "u1");
    const other = await addRepository(`${server.url}/other`, "u1");
    installed = [{ id: "extra", version: { source: "repository", repository: mine.url } }];
    const now = { id: "extra", version: "1.0.0", sha256: hashOf(plugin("extra")) };
    expect(updateFor(now, await all())).toBeNull();
    await expect(fromRepository(other, plugin("extra", "5.0.0"), "extra")).rejects.toThrow(/another plugin with the same id/);
    await expect(openChoice({ source: "file", file: plugin("extra", "6.0.0") })).rejects.toThrow(/another plugin with the same id/);
    server.commit("mine", { "x.flawtrail-plugin.json": plugin("extra", "1.1.0") });
    await refreshRepositories();
    expect(updateFor(now, await all())).toMatchObject({ version: "1.1.0", trust: "untrusted" });
  });

  it("keeps what it had when it can't be read, and never swaps a file quietly", async () => {
    server.commit("moving", { "x.flawtrail-plugin.json": plugin("extra") });
    const r = await addRepository(`${server.url}/moving`, "u1");
    repos[0]!.plugins[0]!.sha256 = hashOf(plugin("extra", "2.0.0"));
    await expect(fromRepository(r, plugin("extra", "2.0.0"), "extra")).rejects.toThrow(/changed since Flawtrail looked/);
    repos[0]!.url = `${server.url}/away`;
    await refreshRepositories();
    expect(repos[0]).toMatchObject({ error: expect.stringContaining("no public git repository"), plugins: [expect.objectContaining({ path: "x.flawtrail-plugin.json" })] });
  });
});

it("a plugin's own icon is offered as an address for a picture, and a harmful one keeps the plugin out", async () => {
  const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>';
  await put("a.flawtrail-plugin.json", plugin("alpha", "1.0.0", "Alpha", icon));
  await put("b.flawtrail-plugin.json", plugin("beta", "1.0.0", "Beta", icon.replace("<path", '<path onload="alert(1)"')));
  server.commit("icons", { "x.flawtrail-plugin.json": plugin("extra", "1.0.0", "Extra", icon), "y.flawtrail-plugin.json": plugin("plain") });
  await addRepository(`${server.url}/icons`, "u1");
  const shown = Object.fromEntries((await all()).map((o) => [o.id, o.iconImage]));
  const source = `data:image/svg+xml;base64,${Buffer.from(icon).toString("base64")}`;
  expect(shown).toEqual({ jira: "", alpha: source, extra: source, plain: "" });
  expect((await folderPlugins()).problems).toEqual([expect.stringMatching(/b\.flawtrail.*icon\.svg can't be used\. Its <path> has onload/)]);
});
