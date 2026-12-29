import { DEFAULT_THEME_TOKENS, parseThemeTokens, sameValues, type ThemeTokens } from "@flawtrail/core";
import { and, count, json, publicOrigin, same, there, yesFirst } from "@flawtrail/db";
import { componentReference, themeReference, type ThemeTopic } from "@flawtrail/renderer/theme-reference";
import type { z } from "zod";
import type { AgentAudit } from "./agent";
import type { AgentThemeChange, agentNewThemeSchema, agentThemeCheckSchema, agentThemePreviewQuery, agentThemeSchema } from "./agent-tools";
import type { SessionUser } from "./auth";
import { ThemeRefused, changeFiles, differing, filesFromOne, placeDraft, printsOf, readThemeFiles, filesOfTheme, themeOwnAssets, type ReadThemeFiles, type ThemeFiles } from "./theme-drafts";

// What an agent, an app or an API key does with report themes: it reads them, writes
// their drafts and makes new ones. Only with the permission "Make and edit report
// themes", which only somebody who manages themes can give, and which stops when they no
// longer do (agent-rights.ts). They are the organisation's, so it doesn't matter which
// engagements a key is limited to.
//
// Reports use what is published, and only a person publishes, archives, shares or
// chooses a theme. So nothing here changes a report. The draft from before is kept
// until somebody publishes, and people see who changed it and can undo it.

/** Kept with a theme until a person publishes it or takes it back: Theme.agentChange. */
export interface AgentDraft {
  /** Whose work it is, and through which app or key. */
  by: string;
  via: string;
  at: string;
  /** The draft as it left it, and what each file said then. */
  left: string;
  prints: Record<string, string>;
  /** The draft from before it. Null: an agent made the theme. */
  before: unknown;
}

const STALE = Symbol("stale");
const url = (id: string) => `${publicOrigin() ?? ""}/settings/themes/${id}`;

async function themeFor(agent: SessionUser, id: string) {
  assertAgentMay(agent, "themes");
  const t = await db.Theme.where({ id }).include("latestVersion", (v) => v.select("number", "createdAt", "tokens")).first();
  return t ?? agentError(404, "That theme doesn't exist.");
}
type Known = Awaited<ReturnType<typeof themeFor>>;
const unpublished = (t: Known) => !t.latestVersion || !sameTokens(t.draft, t.latestVersion.tokens);

const about = async (t: Known) => {
  const change = unpublished(t) ? await themeChange(t) : null;
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    isDefault: t.isDefault,
    archived: t.archived,
    /** The version reports use; null: nobody published it yet. */
    published: t.latestVersion ? { version: t.latestVersion.number, date: t.latestVersion.createdAt.toISOString() } : null,
    /** The draft says something else. */
    unpublished: unpublished(t),
    changedByAgent: change && { by: change.by, via: change.via, at: change.at },
    updatedAt: t.updatedAt.toISOString(),
    url: url(t.id),
  };
};

export async function listThemesFor(agent: SessionUser) {
  assertAgentMay(agent, "themes");
  const all = await db.Theme.where({ archived: false }).orderBy([yesFirst((t) => t.isDefault), (t) => t.name.asc()]).include("latestVersion", (v) => v.select("number", "createdAt", "tokens")).all();
  return Promise.all(all.map(about));
}

/** What a program can act on: every problem, and the first one in the sentence. */
const refused = (e: unknown): unknown => {
  if (!(e instanceof ThemeRefused)) return e;
  const { file, line, message } = e.issues[0]!;
  const more = e.issues.length > 1 ? ` There ${e.issues.length === 2 ? "is 1 more problem" : `are ${e.issues.length - 1} more problems`}.` : "";
  return createError({ statusCode: 400, statusMessage: `${file}${line ? `, line ${line}` : ""}: ${message}${more}`.slice(0, 400), data: { issues: e.issues } });
};
const orRefuse = async <T>(run: () => Promise<T>): Promise<T> =>
  run().catch((e) => {
    throw refused(e);
  });

/** The draft of a theme as files. `only`: just these, the rest by name. `max`: with more text than that, only the names, for the caller to choose from. */
export async function agentReadTheme(agent: SessionUser, id: string, only?: readonly string[], max = Infinity) {
  const t = await themeFor(agent, id);
  const { files, assets } = await filesOfTheme(t);
  const texts = Object.fromEntries(Object.entries(files).filter(([f]) => !f.startsWith("assets/")));
  const missing = only?.find((f) => !(f in texts));
  if (missing) agentError(404, assets.some((a) => a.file === missing) ? `${missing} isn't text. GET /api/v1/themes/${id}/assets/… gives its content.` : `The theme has no file ${missing}. It has: ${Object.keys(texts).join(", ")}.`);
  const tooMuch = !only && Object.values(texts).reduce((n, s) => n + s.length, 0) > max;
  const wanted = only ?? (tooMuch ? ["theme.json"] : Object.keys(texts));
  const { issues } = await readThemeFiles(files, new Map(assets.map((a) => [a.id, a]))).catch((e) => {
    if (e instanceof ThemeRefused) return e;
    throw e;
  });
  return {
    ...(await about(t)),
    revision: themeRevision(t.draft),
    works: !issues.length,
    issues,
    files: Object.fromEntries(wanted.map((f) => [f, texts[f]!])),
    ...(wanted.length < Object.keys(texts).length && { otherFiles: Object.entries(texts).filter(([f]) => !wanted.includes(f)).map(([file, text]) => ({ file, characters: text.length })) }),
    assets,
    ...(tooMuch && { message: "There is too much in it to show at once. Ask for the files you need, by their name in otherFiles." }),
  };
}

/** How the files of a theme are written: one topic or one built-in component at a time, since all of it is long. */
export function agentThemeReference(agent: SessionUser, { topic, component }: { topic?: ThemeTopic; component?: string }) {
  assertAgentMay(agent, "themes");
  if (!component) return { topic, text: themeReference(topic) };
  return { component, text: componentReference(component) ?? agentError(404, `There is no built-in component called ${component}. The topic components lists them.`) };
}

/** The bytes of one of a theme's pictures or fonts. */
export async function agentThemeAsset(agent: SessionUser, id: string, assetId: string) {
  const t = await themeFor(agent, id);
  const { assets } = await filesOfTheme(t);
  const found = assets.find((a) => a.id === assetId) && (await db.Asset.first({ id: assetId }));
  if (!found) return agentError(404, "The theme has no such picture or font.");
  return { mime: found.mime, name: found.originalName, bytes: await readAsset(found.path) };
}

/** The draft as one file, as people export it. */
export async function agentThemeFile(agent: SessionUser, id: string) {
  const t = await themeFor(agent, id);
  return { file: await themeExportOf(t), audit: { ...authorOf(agent).actor, action: "exported_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name } } as AgentAudit };
}

/** Long enough for a render that starts at once, and shorter than programs wait for an answer. */
const SHEET_WAIT_MS = 45_000;

/** Pictures of the draft's pages with a made-up report in it, drawn by the worker with the browser that makes the PDFs. */
export async function agentPreviewTheme(agent: SessionUser, id: string, { findings, from, page }: z.infer<typeof agentThemePreviewQuery>) {
  const t = await themeFor(agent, id);
  const revision = themeRevision(t.draft);
  const { files, assets } = await filesOfTheme(t);
  const { issues } = await orRefuse(() => readThemeFiles(files, new Map(assets.map((a) => [a.id, a]))));
  if (issues.length) throw refused(new ThemeRefused(issues));
  const asked = { themeId: id, revision, findings, from, ...(page && { page }) };
  // One that took too long for the answer is there the next time.
  const mine = db.Job.where({ type: "theme-sheet", createdById: agent.id });
  await mine.where((j) => j.createdAt.lt(new Date(Date.now() - 60 * 60_000))).deleteAndCount();
  const known = (await mine.select("id", "payload").all()).find((j) => sameValues(j.payload, asked));
  if (!known) await throttleKey(`theme-sheet:${agent.id}`, { limit: 120, windowMs: 60 * 60_000, lockMs: 60_000 });
  const jobId = known?.id ?? (await db.Job.create({ type: "theme-sheet", payload: json(asked), createdById: agent.id, maxAttempts: 1 })).id;
  for (const until = Date.now() + SHEET_WAIT_MS; Date.now() < until; await new Promise((r) => setTimeout(r, 300))) {
    const job = await db.Job.where({ id: jobId }).select("status", "result", "error").first();
    if (job?.status === "queued" || job?.status === "running") continue;
    await db.Job.where({ id: jobId }).deleteAndCount();
    if (!job) break;
    if (job.status === "failed") {
      const now = await db.Theme.where({ id }).select("draft").first();
      if (now && themeRevision(now.draft) !== revision) agentError(409, "Somebody changed the theme while its pages were drawn. Ask again.");
      agentError(422, `The pages can't be drawn. ${job.error ?? ""}`.trim());
    }
    const { data, ...pages } = job.result as { data: string; pages: number; from: number; to: number };
    return { themeId: id, revision, ...pages, picture: { mimeType: "image/png", data } };
  }
  return agentError(503, "The pages are still being drawn. Ask for the same ones again in a moment.");
}

// ── Writing ──

/** What of this an agent may put in a theme: files it sent itself, for a theme, and what the theme has. */
async function filesSent(agent: SessionUser, change: AgentThemeChange, own: Set<string>) {
  const ids = [...new Set((change.assets ?? []).map((a) => a.fileId))];
  const rows = ids.length ? await db.Asset.where((a) => and(a.id.in(ids), a.engagementId.isNull())).select("id", "kind", "mime").all() : [];
  const sent = new Map(rows.filter((a) => ["image", "logo", "font"].includes(a.kind)).map((a) => [a.id, { type: a.mime }]));
  for (const id of ids) {
    const mine = sent.has(id) && (own.has(id) || (await count(db.ActivityEvent.where({ action: "uploaded_asset", entityId: id, tokenId: agent.tokenId! }))));
    if (!mine) agentError(400, `${id} isn't a file you sent for a theme. Ask for an upload address for a theme, send the file, and use the fileId you get.`);
  }
  return sent;
}

/** The theme these files and changes make, looked at but not stored. */
async function readChange(agent: SessionUser, change: AgentThemeChange, from: ThemeFiles, assets: { id: string; type: string }[], own: Set<string>) {
  const sent = await filesSent(agent, change, own);
  const files = changeFiles(from, change, sent);
  return { files, read: await readThemeFiles(files, new Map([...assets.map((a) => [a.id, a] as const), ...sent])) };
}

/** The licences of the fonts in the files, for whoever shares the theme one day. */
function withLicenses(shared: unknown, read: ReadThemeFiles, tokens: ThemeTokens, before: ThemeTokens | null) {
  const given = Object.fromEntries(read.tokens.fonts.custom.flatMap((f) => (read.licenses.get(f.assetId) ? [[f.family, read.licenses.get(f.assetId)!]] : [])));
  if (!Object.keys(given).length || (before && sameValues(tokens.fonts.custom, before.fonts.custom))) return undefined;
  const was = shared as { fonts?: Record<string, string> } | null;
  return json({ ...was, fonts: { ...given, ...was?.fonts } });
}

const works = (issues: readonly unknown[]) => (issues.length ? `It doesn't work yet: ${issues.length === 1 ? "one thing is" : `${issues.length} things are`} wrong, see issues. Nobody can publish it before that is fixed.` : "It works.");
const saved = async (id: string, read: ReadThemeFiles, files: string[], before: string) => {
  const t = there(await db.Theme.first({ id }));
  return {
    themeId: id,
    name: t.name,
    revision: themeRevision(t.draft),
    changed: files,
    works: !read.issues.length,
    issues: read.issues,
    notes: read.notes,
    assets: (await filesOfTheme(t)).assets.map(({ id, file, name, type }) => ({ id, file, name, type })),
    url: url(id),
    message: `${before} ${works(read.issues)}`,
  };
};

export async function agentWriteTheme(agent: SessionUser, id: string, { revision, name, description, ...change }: z.infer<typeof agentThemeSchema>) {
  const t = await themeFor(agent, id);
  if (t.archived) agentError(409, "This theme is archived, so it can't be changed. A person can restore it.");
  await throttleKey(`agent-edit:${agent.id}`, { limit: 600, windowMs: 60 * 60_000, lockMs: 60_000 });
  if (themeRevision(t.draft) !== revision) return changedSince("theme", await presentTheme(t, revision, change));

  const last = t.agentChange as unknown as AgentDraft | null;
  const { files: from, assets } = await filesOfTheme(t);
  const own = await themeOwnAssets(t.draft, last?.before, t.latestVersion?.tokens);
  const now = parseThemeTokens(t.draft);
  const { read, tokens } = await orRefuse(async () => {
    const { read } = await readChange(agent, change, from, assets, own);
    return { read, tokens: await placeDraft(read, now, agent.id, change.replace) };
  });

  // People know a published theme by its name.
  const said = { name: name ?? newWord(read.about.name, from, "name"), description: description ?? newWord(read.about.description, from, "description") };
  const words = Object.fromEntries(Object.entries(said).filter(([k, v]) => v !== undefined && v !== t[k as "name" | "description"]));
  const keepsWords = t.latestVersion && Object.keys(words).length ? "It keeps its name and description: people change those once a theme is published." : "";
  if (words.name && !keepsWords) await assertNameFree(words.name, id);

  const author = authorOf(agent);
  let changed: string[] = [];
  const row = await changeTheme(id, async (current) => {
    if (current.archived) agentError(409, "Somebody archived this theme just now, so nothing was changed.");
    if (themeRevision(current.draft) !== revision) throw STALE;
    const after = await filesOfTheme({ ...current, draft: tokens });
    changed = differing(printsOf(from), printsOf(after.files));
    const left = themeRevision(tokens);
    if (left === revision) return keepsWords ? {} : words;
    const undone = last && last.before !== null && themeRevision(last.before) === left;
    const kept: AgentDraft = { by: author.id, via: author.via, at: new Date().toISOString(), left, prints: printsOf(after.files), before: last?.left === revision ? last.before : current.draft };
    return { ...(!keepsWords && words), draft: json(tokens), shared: withLicenses(current.shared, read, tokens, now), agentChange: undone ? null : json(kept) };
  }).catch(async (e) => {
    if (e === STALE) return changedSince("theme", await presentTheme(await themeFor(agent, id), revision, change));
    throw e;
  });

  const renamed = row.name !== t.name || row.description !== t.description;
  const message = changed.length || renamed ? `Saved as a draft: reports don't change until a person publishes it at ${url(id)}. The draft from before is kept, so they can undo this.` : "It already says that, so nothing was changed.";
  return {
    ...(await saved(id, read, changed, [message, keepsWords].filter(Boolean).join(" "))),
    audit: (changed.length || renamed ? { ...author.actor, action: "updated_theme", entityType: "theme", entityId: id, metadata: { name: row.name, draft: true, files: changed.slice(0, 40), ...(row.name !== t.name && { renamedFrom: t.name }) } } : null) as AgentAudit | null,
  };
}

/** What theme.json says about the theme, when that isn't what we wrote there. */
const newWord = (value: string, from: ThemeFiles, key: "name" | "description") => (value === (JSON.parse(from["theme.json"]!) as Record<string, string>)[key] ? undefined : value);

async function assertNameFree(name: string, but?: string) {
  const other = await db.Theme.where((t) => and(same(t.name, name), t.archived.eq(false))).select("id").all().then((all) => all.find((t) => t.id !== but));
  if (other) agentError(409, `There is a theme called "${name}" already. Change that one, or choose another name. Its id is ${other.id}.`, { id: other.id });
}

/** The theme as it is now, for whoever was too late: what changed since, as far as that is known, and the files they wanted to write. */
async function presentTheme(t: Known, revision: string, { files: wanted = {}, values }: AgentThemeChange) {
  const last = t.agentChange as unknown as AgentDraft | null;
  const { files } = await filesOfTheme(t);
  const now = printsOf(files);
  const draftIn = [t.latestVersion?.tokens, last?.before].find((d) => d && themeRevision(d) === revision);
  const was = last?.left === revision ? last.prints : draftIn ? printsOf((await filesOfTheme({ ...t, draft: draftIn })).files) : null;
  const changedFiles = was && differing(was, now);
  const show = [...Object.keys(wanted), ...(values ? ["theme.json"] : [])].filter((f) => f in files && !f.startsWith("assets/") && (!changedFiles || changedFiles.includes(f)));
  return { themeId: t.id, revision: themeRevision(t.draft), ...(changedFiles && { changedFiles }), files: Object.fromEntries(show.map((f) => [f, files[f]!])) };
}

/** What a new theme starts as: another one of here, one from a file, or nothing but the standard look. */
async function startFrom(agent: SessionUser, { from, file, name, description }: Pick<z.infer<typeof agentNewThemeSchema>, "from" | "file" | "name" | "description">): Promise<{ files: ThemeFiles; assets: { id: string; type: string }[]; own: Set<string>; now: ThemeTokens | null }> {
  if (from && file) agentError(400, "Send from or file, one of them.");
  if (file) return { files: filesFromOne(file), assets: [], own: await themeOwnAssets(), now: null };
  const other = from ? await themeFor(agent, from) : null;
  const { files, assets } = await filesOfTheme({ name: name ?? "New theme", description: description ?? other?.description ?? "", draft: other?.draft ?? json(DEFAULT_THEME_TOKENS), origin: null, shared: null });
  return { files, assets, own: await themeOwnAssets(other?.draft), now: other && parseThemeTokens(other.draft) };
}

export async function agentCreateTheme(agent: SessionUser, { name, description, from, file, ...change }: z.infer<typeof agentNewThemeSchema>) {
  assertAgentMay(agent, "themes");
  const wrote = change.files?.["theme.json"];
  if (!name && !file && !wrote) agentError(400, "Give it a name.");
  await throttleKey(`agent-theme:${agent.id}`, { limit: 20, windowMs: 60 * 60_000, lockMs: 60_000 });
  const author = authorOf(agent);
  const { read, tokens } = await orRefuse(async () => {
    const start = await startFrom(agent, { from, file, name, description });
    const { read } = await readChange(agent, { ...change, replace: !!wrote && !from && !file }, start.files, start.assets, start.own);
    return { read, tokens: await placeDraft(read, start.now, agent.id) };
  });
  const called = name ?? read.about.name.trim();
  if (!called) agentError(400, "Give it a name.");
  await assertNameFree(called);

  const after = await filesOfTheme({ name: called, description: "", draft: json(tokens), origin: null, shared: null });
  const kept: AgentDraft = { by: author.id, via: author.via, at: new Date().toISOString(), left: themeRevision(tokens), prints: printsOf(after.files), before: null };
  const theme = await db.Theme.create({ name: called, description: (description ?? read.about.description).slice(0, 500), draft: json(tokens), shared: withLicenses(null, read, tokens, null), agentChange: json(kept), createdById: author.id });
  return {
    ...(await saved(theme.id, read, Object.keys(after.files).sort(), `Made as a draft. Nobody can choose it for a report until a person publishes it at ${url(theme.id)}.`)),
    audit: { ...author.actor, action: "created_theme", entityType: "theme", entityId: theme.id, metadata: { name: theme.name, draft: true } } as AgentAudit,
  };
}

/** What a theme would be with these changes, without keeping anything of them. Without a theme the files are a whole one. */
export async function agentCheckTheme(agent: SessionUser, { themeId, ...change }: z.infer<typeof agentThemeCheckSchema>) {
  assertAgentMay(agent, "themes");
  await throttleKey(`agent-edit:${agent.id}`, { limit: 600, windowMs: 60 * 60_000, lockMs: 60_000 });
  const t = themeId ? await themeFor(agent, themeId) : null;
  const start = t ? { ...(await filesOfTheme(t)), own: await themeOwnAssets(t.draft, t.latestVersion?.tokens) } : await startFrom(agent, {});
  try {
    const { read } = await readChange(agent, { ...change, replace: change.replace || (!t && !!change.files?.["theme.json"]) }, start.files, start.assets, start.own);
    return { works: !read.issues.length, issues: read.issues, notes: read.notes, message: works(read.issues) };
  } catch (e) {
    if (e instanceof ThemeRefused) return { works: false, issues: e.issues, notes: [], message: "This can't be saved before it is fixed, see issues." };
    throw e;
  }
}

// ── What people see of it ──

/** What agents did to a draft since a person published it or took it back. */
export async function themeChange(t: { draft: unknown; agentChange: unknown }) {
  const c = t.agentChange as AgentDraft | null;
  if (!c) return null;
  const by = await db.User.where({ id: c.by }).select("name", "kind").first();
  return { by: by?.name ?? "", via: c.via, at: c.at, /** An agent made the theme, so there was nothing before it. */ added: c.before === null, /** People changed the draft after it. */ touched: themeRevision(t.draft) !== c.left };
}

export const draftBeforeAgents = (t: { agentChange: unknown }): unknown => (t.agentChange as AgentDraft | null)?.before ?? null;

/** Back to the draft from before what agents did. */
export async function undoAgentChange(id: string, revision: string | undefined) {
  return changeTheme(id, (now) => {
    const before = draftBeforeAgents(now);
    if (!before) throw sayError(409, "theme.nothingToUndo");
    assertSameDraft(now, revision);
    return { draft: json(before), agentChange: null };
  });
}
