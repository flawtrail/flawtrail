import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parseThemeTokens, type ThemeOrigin, type ThemeTokens } from "@flawtrail/core";
import { closeDb, count, printSubject, signToken, sql, storeAsset, themePrintSubject, there } from "@flawtrail/db";
import { writeTheme } from "@flawtrail/plugin-kit/theme";
import { testDatabase } from "../../worker/test/database";

// Themes as files: one that comes back again and again from the folder it is made in,
// and the draft as the PDF or Word file that customers would get. The routes run as they
// are, against a real PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_theme_files_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubEnv("PLUGIN_CATALOG_URL", "off");
vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
vi.stubGlobal("useRuntimeConfig", () => ({ public: { version: "0.1.0-beta.19", appName: "Flawtrail" } }));
vi.stubGlobal("useStorage", () => ({ getItemRaw: async () => null }));
const UTILS = join(import.meta.dirname, "../server/utils");
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))])
  if (f.endsWith(".ts")) for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, value);
const { accountOf, ACCOUNT } = await import("../server/utils/auth");
const { publishThemeVersion, themeRevision } = await import("../server/utils/themes");
const { shareTheme } = await import("../server/utils/shared-themes");
const { filesOfTheme } = await import("../server/utils/theme-drafts");

type Ev = { who: string | null; params: Record<string, string>; body?: unknown; query: Record<string, string>; headers: Record<string, string> };
vi.stubGlobal("getRouterParam", (e: Ev, name = "id") => e.params[name]);
vi.stubGlobal("readBody", async (e: Ev) => e.body);
vi.stubGlobal("getQuery", (e: Ev) => e.query);
vi.stubGlobal("getHeader", () => undefined);
vi.stubGlobal("setResponseHeaders", (e: Ev, headers: Record<string, string>) => Object.assign(e.headers, headers));
vi.stubGlobal("throttle", async () => undefined);
vi.stubGlobal("keptIp", () => "203.0.113.7");
const signedIn = async (e: Ev) => (e.who ? accountOf(there(await db.User.where({ id: e.who }).with(ACCOUNT).first())) : null);
vi.stubGlobal("resolveSessionUser", signedIn);
vi.stubGlobal("requireUser", signedIn);
vi.stubGlobal("requireThemes", async (e: Ev) => {
  const user = await signedIn(e);
  if (!user?.permissions.includes("themes.manage")) throw Object.assign(new Error("Not allowed"), { statusCode: 403 });
  return user;
});

/** What somebody gets from a route, or how it refuses. */
async function ask<T = Record<string, unknown>>(route: string, o: { who?: string | null; id?: string; job?: string; body?: unknown; query?: Record<string, string> } = {}) {
  const handler = (await import(/* @vite-ignore */ join(import.meta.dirname, `../server/api/${route}.ts`))).default as (e: Ev) => Promise<T>;
  const event: Ev = { who: o.who === undefined ? "ingrid" : o.who, params: { id: o.id ?? "", job: o.job ?? "" }, body: o.body, query: o.query ?? {}, headers: {} };
  return Object.assign(await handler(event).then((got) => ({ status: 200, got, said: "" }), (e: Error & { statusCode?: number }) => {
    if (!e.statusCode) throw e;
    return { status: e.statusCode, got: null as T, said: e.message };
  }), { headers: event.headers });
}

const COVER = '<report-page kind="cover"><h1>{{ doc.title }}</h1></report-page>\n<report-flow><report-body /></report-flow>\n';

describe.skipIf(!hasDb)("themes and files", () => {
  let uploads: string;
  const row = async (id: string) => there(await db.Theme.first({ id }));
  const draftOf = async (id: string) => parseThemeTokens((await row(id)).draft);
  const origin = async (id: string) => (await row(id)).origin as unknown as ThemeOrigin | null;
  const theme = async (tokens: object = {}, name = "Quiet", published = true) => {
    const t = await db.Theme.create({ name, description: "", draft: parseThemeTokens(tokens) as never, createdById: "ingrid" });
    if (published) await publishThemeVersion(t.id, "", "ingrid");
    return t.id;
  };
  const type = async (id: string, change: (t: ThemeTokens) => void) => {
    const draft = await draftOf(id);
    change(draft);
    there(await db.Theme.where({ id }).updateFirst({ draft: draft as never }));
  };
  const versions = () => count(db.ThemeVersion);

  beforeAll(async () => {
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "theme-files-"));
    process.env.SECRETS_KEY ??= "a-key-for-tests-only-of-more-than-32-characters";
  });
  beforeEach(async () => {
    await db.run(sql`TRUNCATE "User", "Role", "Engagement", "OrgSettings", "Theme", "ThemeVersion", "Asset", "Job", "ComponentDefinition", "ActivityEvent" CASCADE`);
    await db.OrgSettings.create({ id: "org", orgName: "Kelpie Pay" });
    const person = async (id: string, permissions: string[]) => {
      await db.Role.create({ id, key: id, name: id, permissions });
      await db.User.create({ id, email: `${id}@kelpie.example`, name: id, roleId: id });
    };
    await person("ingrid", ["themes.manage", "reports.word"]);
    await person("sunniva", ["themes.manage", "reports.word", "users.manage"]);
    await person("jonas", ["themes.manage"]);
    await person("kari", ["findings.write", "users.manage"]);
  });
  afterAll(async () => {
    await closeDb();
    vi.unstubAllEnvs();
    await rm(uploads, { recursive: true, force: true });
  });

  describe("one that is here already", () => {
    /** As its folder is made into a file, once more with something else in it. */
    const file = (change: (t: ThemeTokens) => void = () => undefined, over: object = {}) => {
      const tokens = parseThemeTokens({ identity: { companyName: "Example Ltd" }, code: { format: "flawtrail-theme-code@1", templates: { document: COVER }, styles: "", settings: { groups: [] } } });
      change(tokens);
      return JSON.parse(writeTheme({ id: "quiet", name: "Quiet", version: "1.0.0", description: "Few lines.", publisher: "Mossgate", license: "MIT", demo: ["identity.companyName"], tokens, components: [], assets: [], ...over })) as Record<string, unknown>;
    };
    const bring = (id: string, body: object, who?: string) => ask<{ same: boolean; nothingNew: boolean; kept?: string[] }>("themes/[id]/import.post", { id, body, who });
    const added = async (body: object) => there((await ask<{ id: string }>("themes/import.post", { body })).got).id;

    it("gets the file as its draft, and what was changed here since stays", async () => {
      const id = await added(file());
      await type(id, (t) => (t.colors.accent = "#123456"));
      const next = file((t) => {
        t.colors.primary = "#0a3d2e";
        t.colors.accent = "#ff0000";
        t.code!.templates.document = COVER.replaceAll("h1", "h2");
      });
      expect((await bring(id, next)).got).toMatchObject({ same: false, nothingNew: false, kept: ["Accent"] });
      const now = await draftOf(id);
      expect([now.colors.primary, now.colors.accent, now.identity.companyName]).toEqual(["#0a3d2e", "#123456", "Kelpie Pay"]);
      expect(now.code!.templates.document).toContain("</h2>");
      // Reports have what they had.
      expect(await versions()).toBe(1);
      // The same once more changes nothing, and one step back is the draft from before both.
      expect((await bring(id, next)).got).toMatchObject({ same: true });
      expect((await ask("themes/[id]/update.delete", { id })).status).toBe(200);
      expect((await draftOf(id)).colors).toMatchObject({ primary: parseThemeTokens({}).colors.primary, accent: "#123456" });
    });

    it("is replaced when it was made here, apart from the organisation's own", async () => {
      const id = await theme({ identity: { companyName: "Kelpie Pay" }, colors: { primary: "#111111", accent: "#222222" } });
      expect((await bring(id, file((t) => (t.colors.primary = "#0a3d2e")))).got).toMatchObject({ same: false });
      const now = await draftOf(id);
      expect([now.colors.primary, now.colors.accent, now.identity.companyName]).toEqual(["#0a3d2e", parseThemeTokens({}).colors.accent, "Kelpie Pay"]);
      expect(await origin(id)).toMatchObject({ id: "quiet", source: "file" });
      // Back to a theme that came from nowhere.
      expect((await ask("themes/[id]/update.delete", { id })).status).toBe(200);
      expect((await draftOf(id)).colors.primary).toBe("#111111");
      expect(await origin(id)).toBeNull();
    });

    it("takes an exported one as it is", async () => {
      const id = await theme({ colors: { primary: "#111111" } });
      const exported = JSON.parse((await ask<string>("themes/[id]/export.get", { id })).got) as { tokens: ThemeTokens };
      expect((await bring(id, exported)).got).toEqual({ same: true, nothingNew: true });
      exported.tokens.colors.primary = "#0a3d2e";
      expect((await bring(id, exported)).got).toEqual({ same: false, nothingNew: false });
      expect((await draftOf(id)).colors.primary).toBe("#0a3d2e");
      expect(await versions()).toBe(1);
    });

    it("is left alone by a file of another, while it is archived, and while an agent's changes wait", async () => {
      const id = await added(file());
      const before = await row(id);
      expect(await bring(id, file(undefined, { id: "loud" }))).toMatchObject({ status: 409, said: expect.stringContaining("another theme") });
      for (const bad of [{ name: "Quiet" }, { ...file(), tokens: 5, format: "something" }]) expect((await bring(id, bad)).status).toBe(400);
      expect((await bring(id, file(), "kari")).status).toBe(403);
      const change = { at: "2026-12-29T10:00:00.000Z", tokenId: "t", by: "Scanner", draft: before.draft };
      there(await db.Theme.where({ id }).updateFirst({ agentChange: change as never }));
      expect(await bring(id, file((t) => (t.colors.primary = "#0a3d2e")))).toMatchObject({ status: 409, said: expect.stringContaining("agent") });
      there(await db.Theme.where({ id }).updateFirst({ agentChange: null, archived: true }));
      expect(await bring(id, file((t) => (t.colors.primary = "#0a3d2e")))).toMatchObject({ status: 409, said: expect.stringContaining("Restore") });
      expect((await row(id)).draft).toEqual(before.draft);
    });
  });

  it("has only its own pictures and fonts in it, whatever file its draft names", async () => {
    const e = await db.Engagement.create({ code: "KP-1", title: "Portal", type: "web_app", status: "active" });
    const picture = (colour: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><path fill="${colour}" d="M0 0h1v1z"/></svg>`);
    const logo = await storeAsset(picture("red"), { kind: "logo", userId: "kari" });
    const pasted = await storeAsset(picture("blue"), { kind: "image", userId: "kari", engagementId: e.id });
    const evidence = await storeAsset(Buffer.from("GET /accounts/1042 HTTP/1.1"), { kind: "evidence", originalName: "request.txt", userId: "kari" });
    const id = await theme();
    const draft = { identity: { logo: { assetId: logo.id }, logoInverse: { assetId: evidence.id } }, cover: { image: { assetId: pasted.id } } };
    expect((await ask("themes/[id]/index.patch", { id, who: "jonas", body: { draft } })).status).toBe(200);

    const exported = JSON.parse((await ask<string>("themes/[id]/export.get", { id, who: "jonas" })).got) as { assets: { id: string }[] };
    expect(exported.assets.map((a) => a.id)).toEqual([logo.id]);
    expect((await filesOfTheme(await row(id))).assets.map((a) => a.id)).toEqual([logo.id]);
    const { file } = await shareTheme(await row(id), { id: "quiet", name: "Quiet", version: "1.0.0", description: "Few lines.", publisher: "Mossgate", license: "MIT", source: "", fonts: {}, pictures: ["cover.image"] });
    expect(JSON.stringify(file)).not.toContain(picture("blue").toString("base64"));
  });

  describe("the draft as a PDF or Word file", () => {
    const wanted = async (id: string, o: { who?: string; format?: "pdf" | "docx"; revision?: string } = {}) => ask<{ jobId: string }>("themes/[id]/file.post", { id, who: o.who, body: { format: o.format ?? "pdf", revision: o.revision ?? themeRevision((await row(id)).draft) } });
    const fetched = (id: string, job: string, who?: string, download = true) => ask<Buffer & { status: string }>("themes/[id]/file/[job].get", { id, job, who, query: download ? { download: "1" } : {} });
    /** What the worker opens. */
    const printed = (id: string, pt: string) => ask<{ tokens: ThemeTokens }>("print/theme/[id].get", { id, who: null, query: { pt, findings: "5" } });
    const running = (id: string, status = "running") => db.Job.where({ id }).updateFirst({ status });

    it("is of the draft when they asked, whatever they type meanwhile", async () => {
      const id = await theme({ colors: { primary: "#111111" } });
      const { jobId } = (await wanted(id)).got;
      const job = there(await db.Job.first({ id: jobId }));
      const { revision } = job.payload as { revision: string };
      expect(job).toMatchObject({ type: "theme-pdf", createdById: "ingrid", maxAttempts: 1 });
      await type(id, (t) => (t.colors.primary = "#222222"));
      const pt = signToken(themePrintSubject(id, revision), 60_000);
      // Only while it is being made.
      expect((await printed(id, pt)).status).toBe(404);
      await running(jobId);
      expect((await printed(id, pt)).got.tokens.colors.primary).toBe("#111111");
      expect((await printed(id, signToken(themePrintSubject(id, themeRevision((await row(id)).draft)), 60_000))).got.tokens.colors.primary).toBe("#222222");
      const other = await theme({}, "Loud");
      for (const [of, subject] of [[other, themePrintSubject(id, revision)], [other, themePrintSubject(other, revision)], [id, themePrintSubject(id, "another")]] as const) expect((await printed(of, signToken(subject, 60_000))).status).toBe(404);
      await running(jobId, "done");
      expect((await printed(id, pt)).status).toBe(404);
    });

    it("has a token that opens no report, and a report's opens no theme", async () => {
      const id = await theme();
      const e = await db.Engagement.create({ code: "KP-1", title: "Portal", type: "web_app", status: "active" });
      const revision = themeRevision((await row(id)).draft);
      const report = (of: string, pt: string) => ask("print/[id].get", { id: of, who: null, query: { pt } });
      const themes = signToken(themePrintSubject(id, revision), 60_000);
      expect((await report(e.id, signToken(printSubject(e.id, {}), 60_000))).status).toBe(200);
      for (const of of [e.id, id, `theme-${id}`]) expect((await report(of, themes).catch(() => ({ status: 401 }))).status).not.toBe(200);
      for (const subject of [printSubject(id, {}), printSubject(`theme-${id}`, {}), printSubject(e.id, {})]) expect((await printed(id, signToken(subject, 60_000))).status).toBe(404);
    });

    it("is only for whoever asked, and only while they may have it", async () => {
      const id = await theme();
      const { jobId } = (await wanted(id, { format: "docx" })).got;
      expect((await fetched(id, jobId, undefined, false)).got).toEqual({ status: "queued", error: null });
      expect((await fetched(id, jobId)).status).toBe(404);
      there(await db.Job.where({ id: jobId }).updateFirst({ status: "done", result: { data: Buffer.from("PK a file").toString("base64") } }));
      const got = await fetched(id, jobId);
      expect(String(got.got)).toBe("PK a file");
      expect(got.headers).toMatchObject({ "Cache-Control": "private, no-store", "Content-Disposition": expect.stringMatching(/^attachment.*Quiet\.docx/) });
      // Not for somebody else who manages themes, nor through the address for jobs, whoever asks.
      expect((await fetched(id, jobId, "sunniva")).status).toBe(404);
      expect((await fetched(await theme({}, "Loud"), jobId)).status).toBe(404);
      for (const who of ["ingrid", "sunniva"]) expect((await ask("jobs/[id].get", { id: jobId, who })).status).toBe(404);
      there(await db.Role.where({ id: "ingrid" }).updateFirst({ permissions: ["themes.manage"] }));
      expect((await fetched(id, jobId)).status).toBe(404);
      there(await db.Role.where({ id: "ingrid" }).updateFirst({ permissions: ["reports.word"] }));
      expect((await fetched(id, jobId)).status).toBe(403);
    });

    it("isn't made without the rights, of another draft than they see, or of code with mistakes", async () => {
      const id = await theme();
      expect((await wanted(id, { who: "kari" })).status).toBe(403);
      expect((await wanted(id, { who: "jonas", format: "docx" })).status).toBe(403);
      expect((await wanted(id, { revision: "another" })).status).toBe(409);
      await type(id, (t) => (t.code = { format: "flawtrail-theme-code@1", templates: { document: "<report-flow><p>{{ window }}</p></report-flow>" }, styles: "", settings: { groups: [] } } as unknown as ThemeTokens["code"]));
      expect(await wanted(id)).toMatchObject({ status: 400, said: expect.stringContaining("document") });
      expect(await count(db.Job)).toBe(0);
      expect((await wanted(await theme({}, "Loud"), { who: "jonas" })).status).toBe(200);
    });
  });
});
