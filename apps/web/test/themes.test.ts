import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_CODE_FORMAT, parseThemeTokens, type ThemeOrigin, type ThemeTokens } from "@flawtrail/core";
import type { Prisma, PrismaClient } from "@flawtrail/db";
import { parseCatalog, type Catalog } from "@flawtrail/plugin-kit/catalog";
import { hashOf } from "@flawtrail/plugin-kit/package";
import { writeTheme, type SharedTheme } from "@flawtrail/plugin-kit/theme";
import { buildThemes } from "@flawtrail/plugin-kit/theme-folder";
import { pairPages, sameLook, type PageLook } from "../app/utils/compare-pages";
import { testDatabase } from "../../worker/test/database";

// Report themes with versions: where a newer one comes from, what an update
// leaves alone, which reports it reaches, and that a published version is never
// anything else afterwards. The routes run as they are, against a real
// PostgreSQL in a database of its own, and are skipped without DATABASE_URL.

await testDatabase("_themes_test");
const hasDb = !!process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

type Caught = Error & { statusCode: number };
const refused = (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o);
vi.stubGlobal("createError", refused);
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
vi.stubGlobal("useRuntimeConfig", () => ({ public: { version: "0.1.0-beta.12", appName: "Flawtrail" } }));
/** plugins/dist, as this Flawtrail has it. */
const onBoard = new Map<string, string>();
vi.stubGlobal("useStorage", () => ({ getItemRaw: async (name: string) => onBoard.get(name) ?? null }));

const sources = await import("../server/utils/theme-sources");
const { mergeThemeSources, versionsFor, canBeHad } = sources;

const REAL = await buildThemes(join(import.meta.dirname, "../../../themes"));
type Built = { file: SharedTheme; text: string; sha256: string };
const built = (id: string, version: string, change: (t: ThemeTokens) => void = () => undefined, over: Partial<SharedTheme> = {}): Built => {
  const real = REAL.find((t) => t.theme.id === id)!;
  if (version === "1.0.0") return { file: real.theme, text: real.text, sha256: real.sha256 };
  const tokens = parseThemeTokens(real.theme.tokens);
  change(tokens);
  const { format: _, ...theme } = real.theme;
  const text = writeTheme({ ...theme, version, tokens, ...over });
  return { file: { ...real.theme, version, tokens, ...over }, text, sha256: hashOf(text) };
};
/** What a Flawtrail has on board: the first is the newest, the others are only known. */
const shippedAs = (...versions: Built[]): Parameters<typeof mergeThemeSources>[0][number] => ({
  theme: versions[0]!.file, sha256: versions[0]!.sha256, size: versions[0]!.text.length,
  versions: versions.map((v) => ({ version: v.file.version, sha256: v.sha256, notes: `- About ${v.file.version}.` })),
});

describe("where a newer version comes from", () => {
  const listed = (versions: (Built & { withdrawn?: string; trust?: string; min?: string })[], o: { id?: string; expires?: string } = {}): Catalog =>
    parseCatalog(
      JSON.stringify({
        format: "flawtrail-catalog/1", name: "Test list", sequence: 1, issued: "2026-01-01T00:00:00Z", expires: o.expires ?? "2099-01-01T00:00:00Z", plugins: [],
        themes: [{
          id: o.id ?? "nordic", name: "Nordic", description: "From the list.", publisher: "Flawtrail", license: "MIT",
          versions: versions.map((v) => ({ version: v.file.version, sha256: v.sha256, size: 10, file: `themes/${v.file.version}.json`, trust: v.trust ?? "official", published: "2026-12-01T00:00:00Z", notes: `Listed ${v.file.version}.`, minFlawtrail: v.min, ...(v.withdrawn && { withdrawn: { at: "2026-12-02T00:00:00Z", reason: v.withdrawn } }) })),
        }],
      }),
    );
  const [v10, v11, v12] = [built("nordic", "1.0.0"), built("nordic", "1.1.0", (t) => (t.colors.accent = "#ff0000")), built("nordic", "1.2.0", (t) => (t.colors.accent = "#00ff00"))];
  const have = (v: Built) => ({ version: v.file.version, sha256: v.sha256 });
  const next = (origin: Built, shipped: Built[], catalog: Catalog | null) => {
    const found = versionsFor(have(origin), mergeThemeSources([shippedAs(...shipped)], catalog, "0.1.0-beta.12"));
    return found && { next: found.next && `${found.next.version} ${found.next.source}`, later: found.later?.version ?? null, withdrawn: found.now.withdrawn };
  };

  it("is on board, also without a list", () => {
    expect(next(v10, [v10], null)).toEqual({ next: null, later: null, withdrawn: "" });
    expect(next(v10, [v11, v10], null)).toEqual({ next: "1.1.0 bundled", later: null, withdrawn: "" });
  });

  it("is the newest of the list and what is on board", () => {
    expect(next(v10, [v10], listed([v11, v10]))!.next).toBe("1.1.0 catalog");
    expect(next(v10, [v11, v10], listed([v12, v11, v10]))!.next).toBe("1.2.0 catalog");
    expect(next(v10, [v12, v11, v10], listed([v11, v10]))!.next).toBe("1.2.0 bundled");
    // In both places it is one version, and nothing has to be fetched.
    expect(next(v10, [v11, v10], listed([v11, v10]))!.next).toBe("1.1.0 bundled");
    expect(mergeThemeSources([shippedAs(v11, v10)], listed([v11, v10]), "0.1.0-beta.12")).toHaveLength(1);
    // The list needn't have every version, as long as its keeper says it is the same theme.
    expect(next(v10, [v10], listed([v11]))!.next).toBe("1.1.0 catalog");
  });

  it("is never one that was withdrawn, or that waits for a newer Flawtrail", () => {
    expect(next(v10, [v11, v10], listed([{ ...v11, withdrawn: "Broken." }, v10]))).toEqual({ next: null, later: null, withdrawn: "" });
    expect(next(v11, [v11, v10], listed([{ ...v11, withdrawn: "Broken." }, v10]))!.withdrawn).toBe("Broken.");
    expect(next(v10, [v10], listed([{ ...v12, min: "0.2.0" }, v11, v10]))).toEqual({ next: "1.1.0 catalog", later: "1.2.0", withdrawn: "" });
  });

  it("is only what is on board when the list is out of date", () => {
    const old = listed([v12, v11, v10], { expires: "2026-02-01T00:00:00Z" });
    expect(next(v10, [v10], old)!.next).toBeNull();
    expect(next(v10, [v11, v10], old)!.next).toBe("1.1.0 bundled");
  });

  it("is never another theme that calls itself the same", () => {
    const theirs = built("nordic", "9.0.0", () => undefined, { publisher: "Somebody" });
    const all = mergeThemeSources([shippedAs(v10)], listed([{ ...theirs, trust: "reviewed" }]), "0.1.0-beta.12");
    expect(all.map((t) => [t.id, t.builtIn, t.versions.map((v) => v.version)])).toEqual([["nordic", true, ["1.0.0"]], ["nordic", false, ["9.0.0"]]]);
    expect(versionsFor(have(v10), all)!.next).toBeNull();
    expect(versionsFor(have(theirs), all)!.theme.builtIn).toBe(false);
    expect(versionsFor({ version: "1.0.0", sha256: "0".repeat(64) }, all)).toBeNull();
  });

  it("knows older versions of its own without offering them", () => {
    const [theme] = mergeThemeSources([shippedAs(v12, v11, v10)], null, "0.1.0-beta.12");
    expect(theme!.versions.map((v) => [v.version, canBeHad(v)])).toEqual([["1.2.0", true], ["1.1.0", false], ["1.0.0", false]]);
  });
});

describe("a report before and after, page by page", () => {
  const page = (text: string, over: { look?: string; at?: number[] } = {}): PageLook => ({ text, drawn: [{ look: `${text} ${over.look ?? "black"}`, at: over.at ?? [10, 10, 100, 20] }] });
  const pairs = (a: PageLook[], b: PageLook[]) => pairPages(a, b).map((p) => `${p.before ?? "-"}${p.same ? "=" : "~"}${p.after ?? "-"}`).join(" ");

  it("is the same when everything on it is, give or take rounding", () => {
    expect(sameLook(page("a"), page("a", { at: [10.6, 10, 100, 20] }))).toBe(true);
    expect(sameLook(page("a"), page("a", { at: [12, 10, 100, 20] }))).toBe(false);
    expect(sameLook(page("a"), page("a", { look: "red" }))).toBe(false);
    expect(sameLook(page("a"), { text: "a", drawn: [] })).toBe(false);
  });

  it("puts pages beside each other by what they say", () => {
    const [a, b, c] = [page("a"), page("b"), page("c")];
    expect(pairs([a, b, c], [a, b, c])).toBe("0=0 1=1 2=2");
    expect(pairs([a, b, c], [a, page("b", { look: "red" }), c])).toBe("0=0 1~1 2=2");
    // A page more, and what comes after it is still beside itself.
    expect(pairs([a, b, c], [a, page("new"), b, c])).toBe("0=0 -~1 1=2 2=3");
    expect(pairs([a, b, c], [a, c])).toBe("0=0 1~- 2=1");
    // Text that moved over to the next page.
    expect(pairs([a, page("b1 b2"), c], [a, page("b1"), page("b2"), c])).toBe("0=0 1~1 -~2 2=3");
    expect(pairs([], [a])).toBe("-~0");
  });
});

it("nothing in the code changes a version that was published", () => {
  const root = join(import.meta.dirname, "../../..");
  const found = ["apps/web/server", "apps/worker/src", "packages/db/src"].flatMap((folder) =>
    readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
      .map((f) => `${folder}/${f.replaceAll("\\", "/")}`)
      .filter((f) => f.endsWith(".ts") && !f.includes("/generated/"))
      .flatMap((f) => [...readFileSync(join(root, f), "utf8").matchAll(/themeVersion\.(update|upsert|delete)\w*\((.*)|(?:UPDATE|DELETE FROM) "ThemeVersion"(.*)/g)].map((m) => `${f}: ${m[0]}`)),
  );
  // Only where it is from may be noted later, for themes from before that was kept.
  expect(found).toEqual([`packages/db/src/setup/themes.ts: themeVersion.updateMany({ where: { themeId: id, ...unmarked }, data: { origin: json(origin) } });`]);
});

describe.skipIf(!hasDb)("in an organisation", () => {
  interface Ev {
    who?: string;
    params: Record<string, string>;
    body?: unknown;
    query: Record<string, string>;
  }
  let prisma: PrismaClient;
  let uploads: string;
  let markShippedThemes: (prisma: PrismaClient) => Promise<number>;
  const RUN = randomBytes(4).toString("hex");
  const pid = (s: string) => `themes-${RUN}-${s}`;
  const json = (v: unknown) => v as Prisma.InputJsonValue;

  /** Somebody asks a route, and what they get: the answer, or how it was refused. */
  async function ask<T = Record<string, unknown>>(file: string, o: { who?: "keeper" | "chief" | "tester"; id?: string; more?: Record<string, string>; body?: unknown; query?: Record<string, string> } = {}): Promise<{ status: number; said: string; got: T }> {
    const handler = (await import(/* @vite-ignore */ join(import.meta.dirname, `../server/api/${file}.ts`))).default as (e: Ev) => Promise<unknown>;
    try {
      return { status: 200, said: "", got: (await handler({ who: o.who ?? "chief", params: { id: o.id ?? "", ...o.more }, body: o.body, query: o.query ?? {} })) as T };
    } catch (e) {
      if (!(e as Caught).statusCode) throw e;
      return { status: (e as Caught).statusCode, said: (e as Error).message, got: undefined as T };
    }
  }
  const ok = async <T = Record<string, unknown>>(...a: Parameters<typeof ask>) => {
    const r = await ask<T>(...a);
    expect(r.status, r.said).toBe(200);
    return r.got;
  };

  /** The Flawtrail that runs has these on board, the newest of each first. */
  function runs(...themes: Built[][]) {
    onBoard.clear();
    onBoard.set("themes/index.json", JSON.stringify(themes.map((v) => ({ id: v[0]!.file.id, versions: shippedAs(...v).versions }))));
    for (const [v] of themes) onBoard.set(`themes/${v!.file.id}.json`, v!.text);
  }
  const nordic = (version: string, change?: (t: ThemeTokens) => void) => built("nordic", version, change);
  const first = nordic("1.0.0");
  /** Another accent, a question on every finding and a label. */
  const second = nordic("1.1.0", (t) => {
    t.colors.accent = "#ff0000";
    t.colors.link = "#00aa00";
    t.findingFields = [{ key: "floor", label: "Floor", type: "text", options: [], required: false, help: "" }] as ThemeTokens["findingFields"];
    t.labels = [...t.labels, { key: "board", name: "For the board", color: "#111111" }] as ThemeTokens["labels"];
  });

  type Theme = { id: string; name: string; draft: ThemeTokens; published: ThemeTokens; unpublished: boolean; update: { version: string; sha256: string } | null; origin: { version: string } | null; undoable: boolean; version: { number: number } | null; versions: { number: number; keptBy: number }[] };
  const theme = (id: string) => ok<Theme>("themes/[id]/index.get", { id });
  const make = (name = "Ours", preset = "nordic") => ok<Theme>("themes/index.post", { body: { name, preset } });
  const versions = () => prisma.themeVersion.findMany({ orderBy: [{ themeId: "asc" }, { number: "asc" }] });
  const take = async (id: string) => {
    const { update } = await theme(id);
    return ok<{ nothingNew: boolean }>("themes/[id]/update.post", { id, body: { sha256: update!.sha256 } });
  };

  async function empty() {
    await prisma.reportVersion.deleteMany();
    await prisma.engagement.deleteMany();
    await prisma.theme.updateMany({ data: { latestVersionId: null } });
    await prisma.themeVersion.deleteMany();
    await prisma.theme.deleteMany();
  }
  beforeAll(async () => {
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "themes-uploads-"));
    vi.stubEnv("PLUGIN_CATALOG_URL", "off");
    const db = await import("@flawtrail/db");
    prisma = db.getPrisma();
    ({ markShippedThemes } = await import("../../../packages/db/src/setup/themes"));
    // As Nuxt has them: known everywhere. In this order, because some read others at once.
    const names = ["admin", "access", "activity", "assets", "auth", "client-ip", "customers", "parties", "insights", "systems", "engagements", "findings", "asking", "leads", "locking", "letter", "report", "report-sections", "required-fields", "shared-themes", "themes", "validate"];
    for (const n of names) for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(import.meta.dirname, `../server/utils/${n}.ts`)))) vi.stubGlobal(name, value);
    const { accountOf, ACCOUNT } = await import("../server/utils/auth");
    const user = async (e: Ev) => accountOf(await prisma.user.findUniqueOrThrow({ where: { id: pid(e.who!) }, select: ACCOUNT }));
    const nitro = {
      ...sources,
      prisma,
      collabRooms: { changed: () => undefined, flush: async () => undefined, presence: () => [] },
      getRouterParam: (e: Ev, name: string) => e.params[name],
      readBody: async (e: Ev) => e.body,
      getQuery: (e: Ev) => e.query,
      getHeader: () => undefined,
      getRequestIP: () => "198.51.100.7",
      setResponseHeader: () => undefined,
      verifyToken: () => null,
      printSubject: () => "nothing",
      resolveSessionUser: user,
      requireUser: user,
    };
    for (const [name, value] of Object.entries(nitro)) vi.stubGlobal(name, value);
    await prisma.orgSettings.upsert({ where: { id: "org" }, update: {}, create: { id: "org" } });
    await prisma.orgSettings.update({ where: { id: "org" }, data: { orgName: "Nordlys Energi", customerLetter: true } });
    const roles = { chief: ["themes.manage", "engagements.view_all", "engagements.manage", "findings.write", "reports.deliver"], keeper: ["themes.manage"], tester: ["findings.write"] };
    await prisma.role.createMany({ data: Object.entries(roles).map(([key, permissions]) => ({ id: pid(key), key: pid(key), name: key, permissions })) });
    await prisma.user.createMany({ data: Object.keys(roles).map((who) => ({ id: pid(who), email: `${pid(who)}@nordlys.invalid`, name: who, roleId: pid(who) })) });
  });
  beforeEach(async () => {
    await empty();
    runs([first]);
  });
  afterAll(async () => {
    await empty();
    await prisma.user.deleteMany({ where: { id: { startsWith: `themes-${RUN}` } } });
    await prisma.role.deleteMany({ where: { id: { startsWith: `themes-${RUN}` } } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
    await rm(uploads, { recursive: true, force: true });
  });

  let n = 0;
  const engagement = (o: Partial<Prisma.EngagementUncheckedCreateInput> = {}) => prisma.engagement.create({ data: { code: `T-${RUN}-${++n}`, title: `Portal ${n}`, type: "web_app", status: "active", members: { create: { userId: pid("tester"), role: "lead" } }, ...o } });

  it("a new theme starts from one that came along, as it is now, and gets its updates", async () => {
    runs([second, first]);
    const made = await make("Consultancy");
    const row = await prisma.theme.findUniqueOrThrow({ where: { id: made.id }, include: { versions: true } });
    expect(row).toMatchObject({ name: "Consultancy", isDefault: true, origin: { source: "bundled", id: "nordic", version: "1.1.0", sha256: second.sha256, trust: "official" } });
    expect(row.versions).toHaveLength(1);
    expect((row.draft as unknown as ThemeTokens).identity.companyName).toBe("Nordlys Energi");
    expect(made.update).toBeNull();
    runs([nordic("1.2.0", (t) => (t.colors.accent = "#0000ff")), second, first]);
    expect((await theme(made.id)).update?.version).toBe("1.2.0");
    // A copy knows it too.
    const copy = await ok<Theme>("themes/[id]/duplicate.post", { id: made.id });
    expect((await theme(copy.id)).update?.version).toBe("1.2.0");
    expect(await ask("themes/index.post", { body: { name: "X", preset: "no-such-theme" } })).toMatchObject({ status: 404 });
  });

  it("one from before themes had versions is taken along, and an update leaves alone what was changed", async () => {
    // As every release up to beta.11 made it, with a change of theirs published since.
    const asMade = { ...parseThemeTokens(first.file.tokens), identity: { ...parseThemeTokens(first.file.tokens).identity, companyName: "Nordlys Energi" } };
    const mine = { ...asMade, colors: { ...asMade.colors, accent: "#123456" } };
    const { id } = await prisma.theme.create({ data: { name: "Ours", draft: json(mine), isDefault: true } });
    for (const [i, tokens] of [asMade, mine].entries()) {
      const v = await prisma.themeVersion.create({ data: { themeId: id, number: i + 1, tokens: json(tokens) } });
      await prisma.theme.update({ where: { id }, data: { latestVersionId: v.id } });
    }
    expect((await theme(id)).origin).toBeNull();
    expect(await markShippedThemes(prisma)).toBe(1);
    expect(await theme(id)).toMatchObject({ origin: { version: "1.0.0" }, update: null, unpublished: false });

    runs([second, first]);
    const before = await versions();
    const about = await ok<{ changed: string[]; notes: { version: string }[] }>("themes/[id]/update.get", { id });
    expect(about).toMatchObject({ from: "1.0.0", to: "1.1.0", changed: ["Accent"], notes: [{ version: "1.1.0", notes: "- About 1.1.0." }] });
    await take(id);
    const now = await theme(id);
    expect(now).toMatchObject({ unpublished: true, undoable: true, update: null, kept: ["Accent"] });
    expect(now.draft.colors).toMatchObject({ accent: "#123456", link: "#00aa00" });
    expect(now.draft.identity.companyName).toBe("Nordlys Energi");
    // Nothing of it is in a report yet.
    expect(now.published.colors.link).toBe(asMade.colors.link);
    expect(await versions()).toEqual(before);

    await ok("themes/[id]/update.delete", { id });
    expect((await theme(id)).draft).toEqual(parseThemeTokens(mine));
    await take(id);
    await ok("themes/[id]/publish.post", { id, body: { note: "Nordic 1.1.0" } });
    expect(await theme(id)).toMatchObject({ unpublished: false, undoable: false, version: { number: 3 }, origin: { version: "1.1.0" } });
    expect((await versions()).slice(0, 2)).toEqual(before);
  });

  it("an update with nothing new for them leaves nothing to publish", async () => {
    const { id } = await make();
    const { draft } = await theme(id);
    const same = parseThemeTokens(second.file.tokens);
    await ok("themes/[id]/index.patch", { id, body: { draft: { ...draft, colors: same.colors, findingFields: same.findingFields, labels: same.labels } } });
    await ok("themes/[id]/publish.post", { id, body: {} });
    runs([second, first]);
    expect(await take(id)).toMatchObject({ nothingNew: true, unpublished: false, undoable: false, update: null, origin: { version: "1.1.0" } });
  });

  it("a published version stays what it is, whatever happens to its theme", async () => {
    const { id } = await make();
    const seen = new Map<string, unknown>();
    const check = async () => {
      for (const v of await versions()) {
        if (seen.has(v.id)) expect(v).toEqual(seen.get(v.id));
        seen.set(v.id, v);
      }
    };
    await check();
    const { draft } = await theme(id);
    await ok("themes/[id]/index.patch", { id, body: { draft: { ...draft, colors: { ...draft.colors, primary: "#101010" } }, name: "Renamed" } });
    await check();
    await ok("themes/[id]/publish.post", { id, body: { note: "Darker" } });
    await check();
    runs([second, first]);
    await take(id);
    await check();
    await ok("themes/[id]/publish.post", { id, body: {} });
    await check();
    await ok("themes/[id]/versions/[n]/restore.post", { id, more: { n: "1" } });
    await check();
    // Back at the first version, the update is there again.
    expect((await theme(id)).update?.version).toBe("1.1.0");
    await take(id);
    await ok("themes/[id]/update.delete", { id });
    await ok("themes/[id]/duplicate.post", { id });
    await markShippedThemes(prisma);
    await check();
    expect(seen.size).toBe(4);
  });

  it("a theme with a mistake in its code isn't published, and reports keep the version they have", async () => {
    const { id } = await make("Code", "nordic");
    const { draft } = await theme(id);
    const code = { format: THEME_CODE_FORMAT, templates: { document: `<div v-if="findings"` }, styles: "", settings: { groups: [] } };
    const saved = await ask("themes/[id]/index.patch", { id, body: { draft: { ...draft, code } } });
    expect(saved.status, saved.said).toBe(200);
    const before = await versions();
    expect((await ask("themes/[id]/publish.post", { id, body: {} })).said).toMatch(/^Fix the theme's code first\./);
    expect(await versions()).toEqual(before);
  });

  it("an engagement can stay on the version it has, in everything that is made from it, and come back", async () => {
    const { id } = await make();
    const follows = await engagement({ themeId: id });
    const stays = await engagement();
    // It has no theme of its own, so it has the default one.
    await ok("engagements/[id]/index.patch", { id: stays.id, body: { keep: { themeId: id, version: 1 } } });
    runs([second, first]);
    await take(id);
    await ok("themes/[id]/publish.post", { id, body: {} });

    const accent = async (engagement: string) => (await ok<{ tokens: ThemeTokens }>("engagements/[id]/report/index.get", { id: engagement })).tokens.colors.accent;
    const printed = async (engagement: string, query = {}) => (await ok<{ tokens: ThemeTokens }>("print/[id].get", { id: engagement, query })).tokens.colors.accent;
    const old = parseThemeTokens(first.file.tokens).colors.accent;
    expect([await accent(follows.id), await printed(follows.id)]).toEqual(["#ff0000", "#ff0000"]);
    expect([await accent(stays.id), await printed(stays.id)]).toEqual([old, old]);
    const { findingFieldsFor } = await import("@flawtrail/db");
    const asks = async (e: string) => (await findingFieldsFor(prisma, await prisma.engagement.findUniqueOrThrow({ where: { id: e } }))).fields.map((f) => f.key);
    expect(await asks(follows.id)).toContain("floor");
    expect(await asks(stays.id)).not.toContain("floor");
    // Its letter too.
    await prisma.reportVersion.create({ data: { engagementId: stays.id, number: 1, content: {}, data: {}, meta: {}, components: [] } });
    expect((await ok<{ tokens: ThemeTokens }>("engagements/[id]/letter.get", { id: stays.id })).tokens.colors.accent).toBe(old);

    type E = { theme: unknown; keeps: { version: number; newest: number; labels: { key: string }[] } | null };
    const settings = await ok<E>("engagements/[id]/index.get", { id: stays.id });
    expect(settings).toMatchObject({ theme: null, keeps: { id, name: "Ours", version: 1, newest: 2, asks: [] } });
    expect(settings.keeps!.labels.map((l) => l.key)).not.toContain("board");
    expect((await theme(id)).versions.map((v) => [v.number, v.keptBy])).toEqual([[2, 0], [1, 1]]);

    // Another default theme doesn't move it either.
    const other = await make("Other");
    await ok("themes/[id]/default.post", { id: other.id });
    expect(await accent(stays.id)).toBe(old);

    await ok("engagements/[id]/index.patch", { id: stays.id, body: { keep: null, themeId: id } });
    expect(await accent(stays.id)).toBe("#ff0000");
    expect((await ok<E>("engagements/[id]/index.get", { id: stays.id })).keeps).toBeNull();
  });

  it("another theme starts with its newest version, and only a version of the theme it has can be kept", async () => {
    const a = await make("A");
    const b = await make("B");
    const e = await engagement({ themeId: a.id });
    const patch = (body: object, who?: "tester") => ask("engagements/[id]/index.patch", { id: e.id, body, who });
    expect(await patch({ keep: { themeId: b.id, version: 1 } })).toMatchObject({ status: 409 });
    expect(await patch({ keep: { themeId: a.id, version: 7 } })).toMatchObject({ status: 400, said: "That theme has no version 7." });
    // Its lead can do it, without the right to manage themes.
    expect((await patch({ keep: { themeId: a.id, version: 1 } }, "tester")).status).toBe(200);
    const kept = async () => (await prisma.engagement.findUniqueOrThrow({ where: { id: e.id }, include: { themeVersion: true } })).themeVersion?.themeId ?? null;
    expect(await kept()).toBe(a.id);
    // Saving the rest of the settings leaves it.
    await patch({ title: "Portal", themeId: a.id });
    expect(await kept()).toBe(a.id);
    await patch({ themeId: b.id });
    expect(await kept()).toBeNull();
    await patch({ themeId: a.id, keep: { themeId: a.id, version: 1 } });
    expect(await kept()).toBe(a.id);
    const log = await prisma.activityEvent.findMany({ where: { engagementId: e.id }, orderBy: { createdAt: "asc" } });
    expect(log[0]).toMatchObject({ action: "updated_engagement", metadata: { changed: ["themeVersion"] } });
  });

  it("says which reports get a new version, and counts those somebody can't open", async () => {
    const { id } = await make();
    const other = await make("Other");
    const v1 = (await prisma.themeVersion.findFirstOrThrow({ where: { themeId: id } })).id;
    const byDefault = await engagement();
    const chosen = await engagement({ themeId: id, status: "reporting" });
    const stays = await engagement({ themeId: id, themeVersionId: v1 });
    for (const e of [{ themeId: other.id }, { themeId: id, status: "delivered" }, { status: "closed" }]) await engagement(e);
    type Reports = Record<"change" | "stay", { items: { id: string; version: number | null }[]; more: number }>;
    const seen = await ok<Reports>("themes/[id]/reports.get", { id });
    expect(seen.change.items.map((e) => e.id).sort()).toEqual([byDefault.id, chosen.id].sort());
    expect(seen.stay.items).toMatchObject([{ id: stays.id, version: 1 }]);
    expect([seen.change.more, seen.stay.more]).toEqual([0, 0]);
    // Whoever manages themes without being on the teams doesn't learn which they are.
    expect(await ok<Reports>("themes/[id]/reports.get", { id, who: "keeper" })).toEqual({ change: { items: [], more: 2 }, stay: { items: [], more: 1 } });
    expect((await ok<Reports>("themes/[id]/reports.get", { id: other.id })).change.items).toHaveLength(1);
  });

  it("a report can be left as it is in the same step, by somebody who can change its settings", async () => {
    const { id } = await make();
    const v1 = (await prisma.themeVersion.findFirstOrThrow({ where: { themeId: id } })).id;
    const [follows, stays, delivered] = [await engagement({ themeId: id }), await engagement(), await engagement({ themeId: id, status: "delivered" })];
    runs([second, first]);
    await take(id);
    const kept = async (e: string) => (await prisma.engagement.findUniqueOrThrow({ where: { id: e } })).themeVersionId;
    const before = await versions();
    // Neither one that is finished, nor one of somebody else's.
    for (const keep of [[delivered.id], [stays.id, "nothing"]]) expect(await ask("themes/[id]/publish.post", { id, body: { keep } })).toMatchObject({ status: 409 });
    expect(await ask("themes/[id]/publish.post", { id, who: "keeper", body: { keep: [stays.id] } })).toMatchObject({ status: 409 });
    expect([await versions(), await kept(stays.id)]).toEqual([before, null]);

    await ok("themes/[id]/publish.post", { id, body: { keep: [stays.id] } });
    expect([await kept(stays.id), await kept(follows.id), await kept(delivered.id)]).toEqual([v1, null, null]);
    expect(await prisma.activityEvent.findMany({ where: { engagementId: stays.id } })).toMatchObject([{ action: "updated_engagement", metadata: { changed: ["themeVersion"] } }]);
  });

  it("is only for people who manage themes", async () => {
    const { id } = await make();
    const calls = ["themes/[id]/reports.get", "themes/[id]/update.get", "themes/[id]/update.post", "themes/[id]/update.delete", "themes/[id]/publish.post", "themes/index.post", "themes/market/index.get", "themes/market/install.post"];
    for (const c of calls) expect([c, (await ask(c, { id, who: "tester", body: { sha256: first.sha256, name: "X" } })).status]).toEqual([c, 403]);
  });

  it("browsing shows each theme once, and one that came along can be looked at and added", async () => {
    await make();
    runs([second, first], [built("corporate", "1.0.0")]);
    const { themes, on } = await ok<{ themes: { id: string; builtIn: boolean; version: string; sha256: string; installed: { name: string }[]; refused: string }[]; on: boolean }>("themes/market/index.get");
    expect(on).toBe(false);
    expect(themes.map((t) => [t.id, t.version, t.builtIn, t.installed.map((i) => i.name)])).toEqual([["nordic", "1.1.0", true, ["Ours"]], ["corporate", "1.0.0", true, []]]);
    const look = await ok<{ tokens: ThemeTokens }>("themes/market/[sha].get", { more: { sha: second.sha256 } });
    expect(look.tokens.colors.accent).toBe("#ff0000");
    // An older one is known, but there is no file of it here.
    expect((await ask("themes/market/[sha].get", { more: { sha: first.sha256 } })).status).toBe(404);
    const added = await ok<Theme>("themes/market/install.post", { body: { sha256: themes[1]!.sha256 } });
    expect((await prisma.theme.findUniqueOrThrow({ where: { id: added.id } })).origin as unknown as ThemeOrigin).toMatchObject({ source: "bundled", id: "corporate" });
  });
});
