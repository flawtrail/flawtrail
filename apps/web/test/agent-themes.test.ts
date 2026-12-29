import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_THEME_TOKENS, parseThemeTokens, type TokenRight } from "@flawtrail/core";
import { closeDb, count, sql, storeAsset, there } from "@flawtrail/db";
import type { PrintedReport } from "@flawtrail/renderer/docx";
import type { H3Event } from "h3";
import { testDatabase } from "../../worker/test/database";

// What agents, apps and API keys do with report themes: who may, what never
// happens to a report because of it, and what people see and can undo. Against a
// real PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_agent_themes_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubEnv("NUXT_PUBLIC_ORIGIN", "https://flawtrail.example");
vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
vi.stubGlobal("useRuntimeConfig", () => ({ public: { version: "0.1.0-beta.19", appName: "Flawtrail" } }));
vi.stubGlobal("useStorage", () => ({ getItemRaw: async () => null }));
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { agentCheckTheme, agentCreateTheme, agentPreviewTheme, agentReadTheme, agentThemeAsset, agentThemeFile, agentThemeReference, agentWriteTheme, listThemesFor, themeChange, undoAgentChange } = utils as typeof import("../server/utils/agent-themes");
const { MCP_INPUTS, agentNewThemeSchema, agentThemeCheckSchema, agentThemePreviewQuery, agentThemeSchema } = utils as typeof import("../server/utils/agent-tools");
const { ACCOUNT, accountOf, callerWithGiver, requireApiToken, withOwner } = utils as typeof import("../server/utils/auth");
const { agentMayUse } = utils as typeof import("../server/utils/agent-rights");
const { checkToken, issueToken, newTokenSchema } = utils as typeof import("../server/utils/agent-tokens");
const { connectionRules } = utils as typeof import("../server/utils/connections");
const { checkOwnKey, newOwnKeySchema, ownRights } = utils as typeof import("../server/utils/own-keys");
const { publishThemeVersion, themeRevision, themeSummary } = utils as typeof import("../server/utils/themes");
const { receiveUpload, uploadPassFor } = utils as typeof import("../server/utils/agent-uploads");
const { createEngagement } = utils as typeof import("../server/utils/engagements");
type Agent = Parameters<typeof listThemesFor>[0];

// What the server gives every request, as far as this needs it.
type Asked = { headers: Record<string, string>; body?: unknown; params?: Record<string, string> };
vi.stubGlobal("getHeader", (e: Asked, name: string) => e.headers[name]);
vi.stubGlobal("readBody", async (e: Asked) => e.body);
vi.stubGlobal("readRawBody", async (e: Asked) => e.body);
vi.stubGlobal("getRouterParam", (e: Asked, name = "id") => e.params?.[name]);
vi.stubGlobal("getUserSession", async () => ({}));
vi.stubGlobal("throttle", async () => undefined);
vi.stubGlobal("throttleKey", async () => undefined);
vi.stubGlobal("keptIp", () => "203.0.113.7");
const asked = (o: Partial<Asked>) => ({ headers: {}, context: {}, ...o }) as unknown as H3Event;

const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex");
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>';
const FONT = Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(40, 7)]);
const b64 = (b: string | Buffer) => Buffer.from(b as string).toString("base64");
const COVER = '<report-page kind="cover"><h1>{{ doc.title }}</h1></report-page>\n<report-flow><report-body /></report-flow>\n';

describe.skipIf(!hasDb)("report themes and agents", () => {
  let uploads: string;
  let house: string;
  let next = 0;

  const account = (id: string) => db.User.where({ id }).with(ACCOUNT).first().then(there);
  const person = async (id: string) => accountOf(await account(id));
  /** The agent, as a request with a new key of it is, made by `by`. */
  const withKey = async (rights: TokenRight[] = ["themes"], by: string | null = "ingrid", more: object = {}): Promise<Agent & { again: () => Promise<Agent | null> }> => {
    const n = ++next;
    const row = await db.ApiToken.create({ name: `t${n}`, prefix: "sk_", tokenHash: `hash-${n}`, userId: "maker", rights, engagementIds: [], createdById: by, ...more });
    const again = async () => callerWithGiver(there(await db.ApiToken.with(withOwner).where({ id: row.id }).first()), await connectionRules());
    return { ...(await again())!, again };
  };
  const theme = async (name: string, tokens: object = {}, published = true) => {
    const t = await db.Theme.create({ name, description: "", draft: parseThemeTokens(tokens) as never, createdById: "ingrid" });
    if (published) await publishThemeVersion(t.id, "", "ingrid");
    return t.id;
  };
  const row = async (id: string) => there(await db.Theme.where({ id }).include("latestVersion").first());
  const draftOf = async (id: string) => parseThemeTokens((await row(id)).draft);
  const make = (a: Agent, b: object) => agentCreateTheme(a, agentNewThemeSchema.parse(b));
  const change = async (a: Agent, id: string, b: object, revision?: string) => agentWriteTheme(a, id, agentThemeSchema.parse({ revision: revision ?? themeRevision((await row(id)).draft), ...b }));
  const check = (a: Agent, b: object) => agentCheckTheme(a, agentThemeCheckSchema.parse(b));
  const preview = (a: Agent, o: object = {}) => agentPreviewTheme(a, house, agentThemePreviewQuery.parse(o));
  const refused = (statusCode: number, part = "") => ({ statusCode, message: expect.stringContaining(part) });
  /** Sends a file the way curl does, and keeps what a route records. */
  const send = async (a: Agent, use: "theme" | "evidence", name: string, bytes: Buffer) => {
    const { header } = uploadPassFor(a, use);
    const { agent, audit, ...r } = await receiveUpload(asked({ headers: { authorization: header.replace("Authorization: ", "") }, body: bytes }), name);
    await db.ActivityEvent.create({ action: audit!.action, entityType: "asset", entityId: audit!.entityId!, actorId: agent.id, tokenId: agent.tokenId! });
    return (r as { fileId: string }).fileId;
  };

  beforeAll(async () => {
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "agent-themes-"));
    process.env.SECRETS_KEY ??= "a-key-for-tests-only-of-more-than-32-characters";
  });
  beforeEach(async () => {
    await db.run(sql`TRUNCATE "User", "Role", "Engagement", "Customer", "Vendor", "OrgSettings", "Theme", "ThemeVersion", "Asset", "Job", "ComponentDefinition", "ActivityEvent", "Counter" CASCADE`);
    await db.OrgSettings.create({ id: "org", orgName: "Kelpie Pay", connectApps: true });
    const role = (id: string, permissions: string[]) => db.Role.create({ id, key: id, name: id, permissions });
    await role("designer", ["findings.write", "agents.manage", "themes.manage", "engagements.manage"]);
    await role("tester", ["findings.write", "agents.manage"]);
    await role("agent", ["agent.submit", "imports.run"]);
    const user = (id: string, roleId: string, more: object = {}) => db.User.create({ id, email: `${id}@kelpie.example`, name: id[0]!.toUpperCase() + id.slice(1), roleId, ...more });
    await user("ingrid", "designer");
    await user("jonas", "tester");
    await user("maker", "agent", { kind: "agent", ownerId: "jonas" });
    house = await theme("House style", { colors: { primary: "#1f5a6e" } });
  });
  afterAll(async () => {
    await closeDb();
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  describe("without the permission", () => {
    const EVERYTHING: Record<string, (a: Agent) => Promise<unknown>> = {
      list: (a) => listThemesFor(a),
      read: (a) => agentReadTheme(a, house),
      export: (a) => agentThemeFile(a, house),
      picture: (a) => agentThemeAsset(a, house, "cm0"),
      create: (a) => make(a, { name: "Mine" }),
      copy: (a) => make(a, { name: "Mine", from: house }),
      write: (a) => change(a, house, { values: { "colors.primary": "#000000" } }),
      check: (a) => check(a, { themeId: house }),
      preview: (a) => preview(a),
      upload: async (a) => uploadPassFor(a, "theme"),
    };
    const nothingWorks = async (a: Agent, part = "") => {
      for (const [what, act] of Object.entries(EVERYTHING)) await expect(act(a), what).rejects.toMatchObject(refused(403, part));
      expect(await count(db.Theme)).toBe(1);
      expect((await row(house)).agentChange).toBeNull();
      for (const tool of ["list_themes", "read_theme", "write_theme", "check_theme", "preview_theme"] as const) expect(agentMayUse(a, tool), tool).toBe(false);
    };

    it("nothing works, not even reading, and the tools aren't in the list", async () => {
      await nothingWorks(await withKey([]), "read-only");
      await nothingWorks(await withKey(["findings", "report", "log", "imports", "engagements"]), "report themes");
    });

    it("nor when whoever gave it can't manage themes any more, or is gone", async () => {
      await nothingWorks(await withKey(["themes"], "jonas"));
      await nothingWorks(await withKey(["themes"], null));
      const key = await withKey();
      expect(await listThemesFor(key)).toHaveLength(1);
      there(await db.Role.where({ id: "designer" }).updateFirst({ permissions: ["findings.write", "agents.manage"] }));
      await nothingWorks((await key.again())!);
      there(await db.Role.where({ id: "designer" }).updateFirst({ permissions: ["themes.manage"] }));
      expect(await listThemesFor((await key.again())!)).toHaveLength(1);
      there(await db.User.where({ id: "ingrid" }).updateFirst({ isActive: false }));
      await nothingWorks((await key.again())!);
    });

    it("nor when they came to work for some customers only, at a customer, or for a consultancy", async () => {
      const key = await withKey();
      const nord = await db.Customer.create({ key: "NORD", name: "Nordlys Energi" });
      const mossgate = await db.Vendor.create({ name: "Mossgate" });
      for (const as of [{ someCustomers: true }, { customerId: nord.id }, { vendorId: mossgate.id }]) {
        there(await db.User.where({ id: "ingrid" }).updateFirst(as));
        await nothingWorks((await key.again())!);
        there(await db.User.where({ id: "ingrid" }).updateFirst({ someCustomers: false, customerId: null, vendorId: null }));
      }
      // Nor a key of an agent that a consultancy looks after.
      there(await db.User.where({ id: "jonas" }).updateFirst({ vendorId: mossgate.id }));
      await nothingWorks((await key.again())!);
    });

    it("can be given only by somebody who has it", async () => {
      const wants = newTokenSchema.parse({ name: "CI", rights: ["themes"], all: false, engagementIds: [] });
      expect(await checkToken(await person("ingrid"), wants, "maker", await account("jonas"))).toEqual([]);
      await expect(checkToken(await person("jonas"), wants, "maker", await account("jonas"))).rejects.toMatchObject(refused(403));
      const mossgate = await db.Vendor.create({ name: "Mossgate" });
      there(await db.User.where({ id: "jonas" }).updateFirst({ vendorId: mossgate.id }));
      await expect(checkToken(await person("ingrid"), wants, "maker", await account("jonas"))).rejects.toMatchObject(refused(403));
      expect([ownRights(await person("jonas")).includes("themes"), ownRights(await person("ingrid")).includes("themes")]).toEqual([false, true]);
      const own = newOwnKeySchema.parse({ name: "CLI", rights: ["themes"], all: false, engagementIds: [] });
      await expect(checkOwnKey(await person("jonas"), own)).rejects.toMatchObject(refused(403));
    });

    it("lasts for somebody's own key as long as they manage themes", async () => {
      const [me, b] = [await person("ingrid"), newOwnKeySchema.parse({ name: "CLI", rights: ["themes"], all: false, engagementIds: [] })];
      await checkOwnKey(me, b);
      const { secret } = await db.transaction((tx) => issueToken(tx, me, me.id, b));
      const call = () => requireApiToken(asked({ headers: { authorization: `Bearer ${secret}` } }), "themes");
      expect(await listThemesFor(await call())).toHaveLength(1);
      there(await db.Role.where({ id: "designer" }).updateFirst({ permissions: ["findings.write"] }));
      await expect(call()).rejects.toMatchObject(refused(403));
    });
  });

  describe("what it writes", () => {
    it("is a draft: reports keep what is published, and the person publishes", async () => {
      const key = await withKey();
      const before = await row(house);
      const done = await change(key, house, { values: { "colors.primary": "#803020" }, files: { "templates/document.vue": COVER } });
      expect(done).toMatchObject({ themeId: house, works: true, issues: [], changed: ["settings.json", "templates/document.vue", "theme.json"], url: `https://flawtrail.example/settings/themes/${house}`, message: expect.stringContaining("until a person publishes it") });
      const now = await row(house);
      expect(now).toMatchObject({ latestVersionId: before.latestVersionId, isDefault: false, archived: false, name: "House style" });
      expect(parseThemeTokens(now.latestVersion!.tokens).colors.primary).toBe("#1f5a6e");
      expect((await draftOf(house)).colors.primary).toBe("#803020");
      expect(done.audit).toMatchObject({ action: "updated_theme", entityId: house, metadata: { draft: true } });
      expect(await themeSummary(house, await person("ingrid"))).toMatchObject({ unpublished: true, change: { by: "Maker", added: false, touched: false } });
      // Whoever doesn't make themes hears nothing of it.
      expect((await themeSummary(house, await person("jonas"))).change).toBeNull();
      await publishThemeVersion(house, "", "ingrid");
      expect((await themeSummary(house, await person("ingrid"))).change).toBeNull();
    });

    it("can be undone, also after several changes in a row", async () => {
      const key = await withKey();
      const first = await change(key, house, { values: { "colors.primary": "#803020" } });
      await change(key, house, { values: { "colors.accent": "#404040" } }, first.revision);
      const seen = themeRevision((await row(house)).draft);
      await expect(undoAgentChange(house, first.revision)).rejects.toMatchObject(refused(409));
      await undoAgentChange(house, seen);
      expect(themeRevision((await row(house)).draft)).toBe(themeRevision((await row(house)).latestVersion!.tokens));
      await expect(undoAgentChange(house, themeRevision((await row(house)).draft))).rejects.toMatchObject(refused(409, "no changes by an agent"));
    });

    it("never goes over what a person changed meanwhile, and says what that was", async () => {
      const key = await withKey();
      const { revision } = await agentReadTheme(key, house);
      const mine = parseThemeTokens({ colors: { primary: "#1f5a6e", accent: "#222222" } });
      there(await db.Theme.where({ id: house }).updateFirst({ draft: mine as never }));
      const late = await change(key, house, { values: { "colors.primary": "#803020" } }, revision).catch((e: unknown) => e);
      expect(late).toMatchObject({ statusCode: 409, data: { code: "changed", now: { revision: themeRevision(mine), changedFiles: ["theme.json"], files: { "theme.json": expect.stringContaining("#222222") } } } });
      expect(await draftOf(house)).toEqual(mine);
      // Having seen it, it goes on from there. What the person had is what undoing brings back.
      await change(key, house, { values: { "colors.primary": "#803020" } }, themeRevision(mine));
      expect((await draftOf(house)).colors).toMatchObject({ primary: "#803020", accent: "#222222" });
      await undoAgentChange(house, themeRevision((await row(house)).draft));
      expect(await draftOf(house)).toEqual(mine);
    });

    it("says that a person changed it after the agent did", async () => {
      const key = await withKey();
      await change(key, house, { values: { "colors.primary": "#803020" } });
      const tokens = await draftOf(house);
      there(await db.Theme.where({ id: house }).updateFirst({ draft: { ...tokens, colors: { ...tokens.colors, link: "#00308f" } } as never }));
      expect(await themeChange(await row(house))).toMatchObject({ touched: true });
    });

    it("keeps the name of a published theme, and can't touch an archived one", async () => {
      const key = await withKey();
      expect((await change(key, house, { name: "Mine now" })).message).toContain("keeps its name");
      expect((await row(house)).name).toBe("House style");
      there(await db.Theme.where({ id: house }).updateFirst({ archived: true }));
      await expect(change(key, house, { values: { "colors.primary": "#803020" } })).rejects.toMatchObject(refused(409, "archived"));
      expect(await listThemesFor(key)).toEqual([]);
    });

    it("takes nothing for a change that changes nothing", async () => {
      const done = await change(await withKey(), house, { values: { "colors.primary": "#1f5a6e" } });
      expect(done).toMatchObject({ changed: [], audit: null, message: expect.stringContaining("nothing was changed") });
      expect((await row(house)).agentChange).toBeNull();
    });
  });

  describe("its pages", () => {
    /** The worker, which is done at once. */
    const draws = (result: object | string) =>
      vi.waitFor(async () => {
        const job = there(await db.Job.where({ type: "theme-sheet", status: "queued" }).first());
        there(await db.Job.where({ id: job.id }).updateFirst(typeof result === "string" ? { status: "failed", error: result } : { status: "done", result: result as never }));
        return job;
      }, 5000);

    it("are drawn by the worker, and nothing of them is kept", async () => {
      const key = await withKey();
      const [seen, job] = await Promise.all([preview(key, { from: "13" }), draws({ pages: 14, from: 13, to: 14, data: "UE5H" })]);
      expect(seen).toMatchObject({ revision: themeRevision((await row(house)).draft), pages: 14, from: 13, to: 14, picture: { mimeType: "image/png", data: "UE5H" } });
      expect(job).toMatchObject({ maxAttempts: 1, payload: { themeId: house, findings: 5, from: 13 } });
      expect(await count(db.Job)).toBe(0);
    });

    it("say why there are none", async () => {
      const key = await withKey();
      await expect(Promise.all([preview(key, { page: 90 }), draws("There is no page 90. The report has 14.")])).rejects.toMatchObject(refused(422, "There is no page 90"));
      await change(key, house, { files: { "templates/document.vue": "<report-flow><p>{{ window }}</p></report-flow>" } });
      await expect(preview(key)).rejects.toMatchObject({ statusCode: 400, data: { issues: [{ file: "templates/document.vue" }] } });
      expect(await count(db.Job)).toBe(0);
    });

    it("are opened only with a token for this draft as it is", async () => {
      const print = (await import("../server/api/print/theme/[id].get")).default as unknown as (e: H3Event) => Promise<PrintedReport>;
      vi.stubGlobal("getQuery", (e: { query: unknown }) => e.query);
      const open = async (pt: string) => print({ ...asked({ params: { id: house } }), query: { pt, findings: "5" } } as unknown as H3Event);
      const revision = themeRevision((await row(house)).draft);
      const shown = await open(signToken(themePrintSubject(house, revision), 60_000));
      expect([shown.data.findings.length, shown.tokens.colors.primary]).toEqual([5, "#1f5a6e"]);
      for (const wrong of [themePrintSubject(house, "another"), themePrintSubject("another", revision), printSubject(house, {})]) await expect(open(signToken(wrong, 60_000))).rejects.toMatchObject({ statusCode: 404 });
      // Nor is it good for an engagement's report.
      expect(await db.Engagement.first({ id: printedEngagement(signToken(themePrintSubject(house, revision), 60_000))! })).toBeNull();
    });
  });

  describe("a new theme", () => {
    it("is a draft that nobody can choose, make the default or see without managing themes", async () => {
      const key = await withKey();
      const done = await make(key, { name: "Night shift", values: { "colors.primary": "#101820" } });
      const t = await row(done.themeId);
      expect(t).toMatchObject({ latestVersionId: null, isDefault: false, createdById: "maker" });
      expect(parseThemeTokens(t.draft).identity.companyName).toBe("Kelpie Pay");
      const [ingrid, jonas] = [await person("ingrid"), await person("jonas")];
      const seen = async (u: Agent) => (await db.Theme.where(themeScope(u)).select("id").all()).map((x) => x.id);
      expect([(await seen(ingrid)).includes(t.id), (await seen(jonas)).includes(t.id)]).toEqual([true, false]);
      for (const u of [ingrid, jonas]) expect(await count(db.Theme.where({ id: t.id }).where(themesToChoose(u)))).toBe(0);
      const e = await createEngagement(ingrid, { title: "Shop", type: "web_app", themeId: t.id, systemIds: [], checklistTemplateIds: [], fields: {} } as never).catch((x: unknown) => x);
      if (!(e instanceof Error)) expect((await db.Engagement.first({ id: (e as { id: string }).id }))!.themeId).not.toBe(t.id);
      const setDefault = (await import("../server/api/themes/[id]/default.post")).default as unknown as (e: H3Event) => Promise<unknown>;
      vi.stubGlobal("requireThemes", async () => ingrid);
      await expect(setDefault(asked({ params: { id: t.id } }))).rejects.toMatchObject(refused(409, "Publish this theme first"));
    });

    it("that is a customer's is only seen by whoever manages themes or tests for them", async () => {
      const themeId = await theme("Harbour Bank");
      await db.Customer.create({ id: "harbour", key: "HARBOUR", name: "Harbour Bank", themeId });
      const seen = async (id: string) => count(db.Theme.where({ id: themeId }).where(themeScope(await person(id))));
      expect([await seen("ingrid"), await seen("jonas")]).toEqual([1, 0]);
      const e = await db.Engagement.create({ code: "PT-1", title: "Online bank", type: "web_app", customerId: "harbour" });
      await db.EngagementMember.create({ engagementId: e.id, userId: "jonas", role: "tester" });
      expect(await seen("jonas")).toBe(1);
      expect(await count(db.Theme.where({ id: house }).where(themeScope(await person("jonas"))))).toBe(1);
    });

    it("can't have the name of another", async () => {
      await expect(make(await withKey(), { name: "house STYLE" })).rejects.toMatchObject({ statusCode: 409, data: { id: house } });
    });

    it("can start from another one, or from one as a file", async () => {
      const key = await withKey();
      const copy = await make(key, { name: "Copy", from: house, values: { "colors.accent": "#404040" } });
      expect((await draftOf(copy.themeId)).colors).toMatchObject({ primary: "#1f5a6e", accent: "#404040" });
      const { file } = await agentThemeFile(key, copy.themeId);
      const again = await make(key, { name: "Again", file: JSON.stringify(file) });
      expect(await draftOf(again.themeId)).toEqual(await draftOf(copy.themeId));
      await expect(make(key, { name: "No", file: "{}" })).rejects.toMatchObject(refused(400, "isn't a theme file"));
    });

    it("can be written after the reference, by topic or by component", async () => {
      const key = await withKey();
      expect(agentThemeReference(key, { topic: "files" }).text).toContain("theme.json");
      expect(agentThemeReference(key, { topic: "files", component: "severity-summary" })).toMatchObject({ component: "severity-summary", text: expect.stringContaining("severity-summary") as string });
      expect(() => agentThemeReference(key, { component: "../secrets" })).toThrow("There is no built-in component");
      expect(MCP_INPUTS.read_theme.safeParse({ themeId: house, component: "severity-summary" }).success).toBe(false);
      expect(() => agentThemeReference({ ...key, rights: ["findings"] }, { topic: "files" })).toThrow();
    });

    it("keeps this organisation's name when the same folder is sent again", async () => {
      const key = await withKey();
      const files = { "theme.json": JSON.stringify({ id: "folder", name: "Folder", version: "1.0.0", description: "One.", publisher: "Mossgate", license: "MIT", values: { colors: { primary: "#101820" } } }) };
      const { themeId, revision } = await make(key, { files });
      expect((await draftOf(themeId)).identity.companyName).toBe("Kelpie Pay");
      expect(await change(key, themeId, { files, replace: true })).toMatchObject({ changed: [], revision });
      const about = JSON.parse(files["theme.json"]) as object;
      await change(key, themeId, { files: { "theme.json": JSON.stringify({ ...about, values: { identity: { companyName: "" } } }) }, replace: true });
      expect(await draftOf(themeId)).toMatchObject({ identity: { companyName: "" }, colors: { primary: DEFAULT_THEME_TOKENS.colors.primary } });
    });

    it("is made from all its files, and read again as the same", async () => {
      const key = await withKey();
      const about = { id: "night", name: "Night", version: "1.0.0", description: "Dark.", publisher: "Kelpie Pay", license: "MIT" };
      const files = {
        "theme.json": JSON.stringify({ ...about, demo: ["identity.companyName"], values: { identity: { companyName: "Fjellvakt", logo: { assetId: "mark" } }, settings: { accent: "#803020" } }, assets: [{ id: "mark", name: "Mark", file: "assets/mark.svg" }] }),
        "settings.json": JSON.stringify({ groups: [{ title: "Colours", fields: [{ key: "accent", label: "Accent", type: "color" }] }] }),
        "styles.css": "h1 { color: {{ s.accent }}; }\r\n",
        "templates/document.vue": COVER,
        "assets/mark.svg": b64(SVG),
      };
      const done = await make(key, { files });
      expect(done).toMatchObject({ name: "Night", works: true, issues: [] });
      const read = await agentReadTheme(key, done.themeId);
      expect(read.files).toMatchObject({ "templates/document.vue": COVER, "styles.css": "h1 { color: {{ s.accent }}; }\n" });
      const logo = read.assets[0]!;
      expect(read).toMatchObject({ published: null, unpublished: true, changedByAgent: { by: "Maker" }, assets: [{ type: "image/svg+xml", size: SVG.length }] });
      expect((await agentThemeAsset(key, done.themeId, logo.id)).bytes.toString()).toBe(SVG);
      // The company in the files is made up, so ours goes there, but the logo is what somebody asked for.
      expect((await draftOf(done.themeId)).identity).toMatchObject({ companyName: "Kelpie Pay", logo: { assetId: logo.id } });
      // The same files again change nothing.
      const texts = { ...read.files, [logo.file]: b64(SVG) };
      expect(await change(key, done.themeId, { files: texts, replace: true })).toMatchObject({ changed: [] });
      // A picture that is there needn't be sent again.
      expect(await change(key, done.themeId, { files: read.files, replace: true })).toMatchObject({ changed: [] });
    });
  });

  describe("what is wrong with it", () => {
    it("is said by file and line, and a template with a mistake is kept as a draft that can't be published", async () => {
      const key = await withKey();
      const done = await change(key, house, { files: { "templates/document.vue": "<report-flow>\n  <p>{{ window.location }}</p>\n</report-flow>\n" } });
      expect(done).toMatchObject({ works: false, issues: [{ file: "templates/document.vue", line: 2, column: expect.any(Number), message: expect.any(String) }], message: expect.stringContaining("doesn't work yet") });
      expect(await agentReadTheme(key, house)).toMatchObject({ works: false, issues: [{ file: "templates/document.vue", line: 2 }] });
    });

    it("isn't kept when the files can't be read as a theme", async () => {
      const key = await withKey();
      const bad = async (b: object, file: string, line?: number) => {
        const e = await change(key, house, b).catch((x: unknown) => x);
        expect(e, file).toMatchObject({ statusCode: 400, data: { issues: [expect.objectContaining({ file, ...(line && { line }) })] } });
        expect(await check(key, { themeId: house, ...b })).toMatchObject({ works: false, issues: [{ file }] });
      };
      await bad({ files: { "theme.json": '{\n  "name": \n}' } }, "theme.json");
      await bad({ files: { "templates/Cover.vue": COVER } }, "templates/Cover.vue");
      await bad({ files: { "secrets.txt": "x" } }, "secrets.txt");
      // What an editor or a system leaves behind isn't a mistake, and isn't kept either.
      expect(await change(key, house, { files: { "../../secrets.txt": "x", ".DS_Store": "x" } })).toMatchObject({ changed: [] });
      await bad({ values: { "colors.primary": "red" } }, "theme.json", 10);
      await bad({ files: { "settings.json": '{\n  "groups": [\n    { "title": "A", "fields": [{ "key": "a b", "label": "A", "type": "text" }] }\n  ]\n}' } }, "settings.json", 3);
      expect((await row(house)).agentChange).toBeNull();
    });

    it("is said for a value that does nothing", async () => {
      expect(await check(await withKey(), { themeId: house, values: { "colors.primry": "#000000" } })).toMatchObject({ works: true, notes: [{ file: "theme.json", message: expect.stringContaining("colors.primry") }] });
    });

    it("a value can't reach into the objects of the program", async () => {
      const key = await withKey();
      for (const path of ["__proto__.polluted", "constructor.prototype.polluted"]) {
        expect(agentThemeSchema.safeParse({ revision: "x", values: { [path]: "yes" } }).success && (await check(key, { themeId: house, values: { [path]: "yes" } }))).not.toBeNull();
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      }
      const own = JSON.parse('{"__proto__":"x","constructor":"x"}') as object;
      await check(key, { themeId: house, files: own }).catch(() => undefined);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it("the library's components stay for people to change", async () => {
      const key = await withKey();
      await db.ComponentDefinition.create({ name: "score-card", label: "Score", template: "<p>{{ props.score }}</p>", css: "", args: [], createdById: "ingrid" });
      const files = { "components/score-card/component.json": JSON.stringify({ label: "Score" }), "components/score-card/template.vue": "<p>{{ props.score }}</p>" };
      expect(await check(key, { themeId: house, files })).toMatchObject({ works: true });
      const other = { ...files, "components/score-card/template.vue": "<p>Mine</p>" };
      await expect(change(key, house, { files: other })).rejects.toMatchObject(refused(400, "only people can add to it"));
      expect(await count(db.ComponentDefinition)).toBe(1);
    });
  });

  describe("pictures and fonts", () => {
    it("are sent first and then named, by whoever sent them", async () => {
      const [key, other] = [await withKey(), await withKey()];
      const cover = await send(key, "theme", "cover.png", PNG);
      const values = { "cover.image": { assetId: "cover" } };
      const b = { values, assets: [{ id: "cover", fileId: cover }] };
      await expect(change(other, house, b)).rejects.toMatchObject(refused(400, "isn't a file you sent"));
      expect(await change(key, house, b)).toMatchObject({ works: true, assets: [{ id: cover, type: "image/png" }] });
      expect((await draftOf(house)).cover.image).toEqual({ assetId: cover });
      // One that no value uses isn't kept.
      const more = await send(key, "theme", "more.svg", Buffer.from(SVG));
      expect(await change(key, house, { assets: [{ id: "more", fileId: more }], values: { "colors.accent": "#404040" } })).toMatchObject({ notes: [{ message: expect.stringContaining('No value uses "more"') }], assets: [{ id: cover }] });
    });

    it("can't be evidence, a file of an engagement, or one that somebody else has here", async () => {
      const key = await withKey(["themes", "findings"]);
      const e = await db.Engagement.create({ code: "PT-1", title: "Shop", type: "web_app", createdById: "ingrid" });
      const proof = await send(key, "evidence", "proof.png", Buffer.concat([PNG, Buffer.from("1")]));
      const pasted = (await storeAsset(Buffer.concat([PNG, Buffer.from("2")]), { kind: "image", userId: "ingrid", engagementId: e.id })).id;
      const theirs = (await storeAsset(Buffer.concat([PNG, Buffer.from("3")]), { kind: "image", userId: "ingrid" })).id;
      for (const fileId of [proof, pasted, theirs, "made-up"]) {
        await expect(change(key, house, { values: { "cover.image": { assetId: "x" } }, assets: [{ id: "x", fileId }] }), fileId).rejects.toMatchObject(refused(400, "isn't a file you sent"));
        // Nor by writing its id where a picture goes.
        expect(await check(key, { themeId: house, values: { "cover.image": { assetId: fileId } } })).toMatchObject({ works: false });
        await change(key, house, { values: { "cover.image": { assetId: fileId }, "colors.accent": `#40404${next++ % 10}` } });
        expect((await draftOf(house)).cover.image).toBeNull();
        await expect(change(key, house, { files: { "assets/x.png": `stored:${fileId}` } })).rejects.toMatchObject(refused(400, "base64"));
      }
      // The organisation's own logo is there for its themes.
      there(await db.OrgSettings.where({ id: "org" }).updateFirst({ logoId: theirs }));
      expect(await change(key, house, { values: { "cover.image": { assetId: "x" } }, assets: [{ id: "x", fileId: theirs }] })).toMatchObject({ works: true });
    });

    it("are what they say they are, and a drawing is only a drawing", async () => {
      const key = await withKey();
      await expect(send(key, "theme", "page.html", Buffer.from("<html><script>1</script></html>"))).rejects.toMatchObject({ statusCode: 415 });
      await expect(send(key, "theme", "logo.svg", Buffer.from(SVG.replace("<path", "<script>1</script><path")))).rejects.toMatchObject({ statusCode: 415 });
      const theme = (name: string, bytes: Buffer | string, values: object) => ({ files: { "theme.json": JSON.stringify({ id: "house", name: "House style", version: "1.0.0", description: "x", publisher: "x", license: "x", values, assets: [{ id: "x", name: "X", file: `assets/${name}` }] }), [`assets/${name}`]: b64(bytes) } });
      const cover = { cover: { image: { assetId: "x" } } };
      await expect(change(key, house, theme("x.svg", SVG.replace("<path", '<path onload="x()"'), cover))).rejects.toMatchObject(refused(400, "more than a drawing"));
      await expect(change(key, house, theme("x.png", "plain text", cover))).rejects.toMatchObject(refused(400, "isn't a picture or a font"));
      await expect(change(key, house, theme("x.woff2", FONT, cover))).rejects.toMatchObject(refused(400, "is a font"));
      const font = theme("x.woff2", FONT, { fonts: { body: "Kelpie Sans", custom: [{ family: "Kelpie Sans", weight: "400", style: "normal", assetId: "x" }] } });
      expect(await change(key, house, font)).toMatchObject({ works: true, assets: [{ type: "font/woff2" }] });
      expect(await count(db.Asset)).toBe(1);
    });

    it("say under which licence a font can be passed on, as the files said it", async () => {
      const key = await withKey();
      const values = { fonts: { body: "Kelpie Sans", custom: [{ family: "Kelpie Sans", weight: "400", style: "normal", assetId: "sans", format: "truetype" }] } };
      const done = await make(key, { files: { "theme.json": JSON.stringify({ id: "sans", name: "Sans", version: "1.0.0", description: "x", publisher: "x", license: "x", values, assets: [{ id: "sans", name: "Kelpie Sans", file: "assets/sans.woff2", license: "OFL-1.1" }] }), "assets/sans.woff2": b64(FONT) } });
      expect((await agentReadTheme(key, done.themeId)).assets).toMatchObject([{ license: "OFL-1.1", type: "font/woff2" }]);
      // A browser skips a font that isn't what the values call it.
      expect((await draftOf(done.themeId)).fonts.custom).toMatchObject([{ format: "woff2" }]);
    });
  });
});
