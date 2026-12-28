import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { LOG_MAX, LOG_OPEN_HOURS, LOG_TEXTS, addressesIn, answerFrom, cleanEntry, findingRef, isAbout, readLogFile, secretsIn, type LogTexts } from "@flawtrail/core";
import { addAll, allOf, and, asIs, type CollectionRowOf, contains, count, everything, has, type On, or, sql, there, type Where } from "@flawtrail/db";
import { whyNotThen, type AgentLogInput, type LogForm, type agentLogPatchSchema, type agentLogQuery } from "./agent-tools";
import type { AgentAudit } from "./agent";
import type { UsedToken } from "./audit-log";
import type { SessionUser } from "./auth";

// The activity log of an engagement: who did what, from where, against what and
// when. For the team only: the routes ask for the full view of the engagement,
// which system owners and customers never have, and no plugin gets it.

const include = db.LogEntry.fragment((l) => l.include("author", (u) => u.select("id", "name", "kind")).include("editedBy", (u) => u.select("id", "name")).include("finding", (f) => f.select("id", "number", "title")));
type LogEntryRow = CollectionRowOf<ReturnType<typeof include>>;

export interface NewLogEntry extends Partial<LogTexts> {
  startedAt: string | Date;
  endedAt?: string | Date | null;
  tags?: string[];
  findingId?: string | null;
  /** Who did it, when that isn't who writes it down. */
  who?: string;
  key?: string;
}

const textsOf = (e: Partial<LogTexts>) => Object.fromEntries(LOG_TEXTS.map((k) => [k, e[k] ?? ""])) as LogTexts;

async function checkFindings(engagementId: string, ids: (string | null | undefined)[]) {
  const asked = [...new Set(ids.flatMap((id) => id ?? []))];
  if (asked.length && (await count(db.Finding.where((f) => and(f.id.in(asked), f.engagementId.eq(engagementId))))) !== asked.length) throw createError({ statusCode: 400, statusMessage: "findingId: no such finding in this engagement." });
}

/** Adds entries. Those that were sent before, by their key, stay as they are. `sender`: whose keys they are. */
export async function addToLog(engagementId: string, author: SessionUser, entries: NewLogEntry[], o: { sender?: string; importId?: string } = {}) {
  await checkFindings(engagementId, entries.map((e) => e.findingId));
  if ((await count(db.LogEntry.where({ engagementId }))) + entries.length > LOG_MAX) throw createError({ statusCode: 409, statusMessage: `An activity log can have at most ${LOG_MAX.toLocaleString("en")} entries. Log one entry per scan, not one per request.` });

  const keyOf = (e: NewLogEntry) => (e.key ? createHash("sha256").update(JSON.stringify([o.sender ?? author.id, e.key])).digest("hex") : null);
  const rows = entries.map((e) => ({
    id: randomUUID() as string,
    engagementId,
    authorId: author.id,
    who: e.who || author.name,
    tokenId: author.tokenId ?? null,
    key: keyOf(e),
    importId: o.importId ?? null,
    startedAt: new Date(e.startedAt),
    endedAt: e.endedAt ? new Date(e.endedAt) : null,
    ...textsOf(e),
    tags: [...new Set(e.tags)],
    findingId: e.findingId ?? null,
  }));
  const added = await addAll(db, "LogEntry", rows, { skip: true });
  const keys = rows.flatMap((r) => r.key ?? []);
  const kept = new Map(keys.length ? (await db.LogEntry.where((l) => and(l.engagementId.eq(engagementId), l.key.in(keys))).select("id", "key").all()).map((r) => [r.key, r.id]) : []);
  return { added, known: rows.length - added, ids: rows.map((r) => (r.key && kept.get(r.key)) || r.id) };
}

// ---------------------------------------------------------------------------
// Reading

/** The filters of the page and its export. */
export const logFilterQuery = z.object({
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  q: z.string().trim().max(200).optional(),
  who: z.string().max(200).optional(),
  target: z.string().trim().max(300).optional(),
});
type LogFilter = z.infer<typeof logFilterQuery>;

/** What was going on between two moments, and says this. */
export async function logWhere(engagementId: string, f: LogFilter): Promise<Where<"LogEntry">> {
  const rules: Where<"LogEntry">[] = [(l) => l.engagementId.eq(engagementId)];
  const { from, to, who, q, target } = f;
  if (to) rules.push((l) => l.startedAt.lte(new Date(to)));
  if (from) rules.push((l) => or(l.startedAt.gte(new Date(from)), l.endedAt.gte(new Date(from))));
  if (who) rules.push((l) => l.who.eq(who));
  if (q) rules.push((l) => or(...LOG_TEXTS.map((k) => contains(l[k], q)), contains(l.who, q), has(l.tags, q)));
  if (target) {
    // 10.20.3.14 is in 10.20.3.0/24 too, which only we can tell.
    const wanted = addressesIn(target);
    const fits = wanted.length ? (await db.LogEntry.where((l) => and(l.engagementId.eq(engagementId), l.target.neq(""))).distinct("target").orderBy((l) => l.target.asc()).limit(10_000).select("target").all()).map((r) => r.target).filter((t) => isAbout(t, wanted)) : [];
    rules.push((l) => or(contains(l.target, target), l.target.in(fits)));
  }
  return allOf(...rules);
}

/** An entry as the app shows it. `reader` null: nobody who could change it. */
function logItem(r: LogEntryRow, tokens: Map<string, UsedToken>, reader: { id: string; canWrite: boolean; canManage: boolean } | null) {
  const used = r.tokenId ? tokens.get(r.tokenId) : null;
  return {
    id: r.id,
    startedAt: r.startedAt.toISOString(),
    endedAt: r.endedAt?.toISOString() ?? null,
    who: r.who,
    author: r.author,
    /** What a person logged it with. An agent's own name says that already. */
    app: r.author?.kind === "human" && used ? used.name : null,
    ...textsOf(r),
    tags: r.tags,
    finding: r.finding ? { id: r.finding.id, ref: r.finding.number ? findingRef(r.finding.number) : null, title: r.finding.title } : null,
    imported: !!r.importId,
    editedAt: r.editedAt?.toISOString() ?? null,
    editedBy: r.editedBy?.name ?? null,
    canChange: !!reader && reader.canWrite && (r.authorId === reader.id || reader.canManage),
  };
}
export type LogItem = ReturnType<typeof logItem>;

type Reader = { user: SessionUser; canWrite: boolean; canManage: boolean };
const items = async (rows: LogEntryRow[], a: Reader | null) => {
  const tokens = await tokensFor(rows);
  return rows.map((r) => logItem(r, tokens, a && { id: a.user.id, canWrite: a.canWrite, canManage: a.canManage }));
};

const NEWEST = [(l: On<"LogEntry">) => l.startedAt.desc(), (l: On<"LogEntry">) => l.id.desc()];

/** One page, the newest first. */
async function logPage(engagementId: string, f: LogFilter & { after?: string; limit: number }) {
  const where = await logWhere(engagementId, f);
  const last = f.after ? decodeCursor(f.after) : null;
  const rows = await db.LogEntry.where(where)
    .where((l) => (last ? or(l.startedAt.lt(last.t), and(l.startedAt.eq(last.t), l.id.lt(last.id))) : everything()))
    .orderBy(NEWEST)
    .limit(f.limit + 1)
    .with(include)
    .all();
  const page = rows.slice(0, f.limit);
  const end = page.at(-1);
  return { rows: page, next: rows.length > f.limit && end ? encodeCursor({ createdAt: end.startedAt, id: end.id }) : null };
}

export async function readLog(engagementId: string, a: Reader, f: LogFilter & { after?: string; limit: number }) {
  const { rows, next } = await logPage(engagementId, f);
  return { items: await items(rows, a), next };
}

/** What the form and the filters offer, and where this person's last entry was from and against. */
export async function logKnown(engagementId: string, user: SessionUser) {
  const most = async (by: "who" | "tool" | "source" | "target" | "account", take: number) =>
    (await db.rows(sql`SELECT ${asIs(`"${by}"`)} AS said FROM "LogEntry" WHERE "engagementId" = ${engagementId} AND ${asIs(`"${by}"`)} <> '' GROUP BY 1 ORDER BY count(*) DESC LIMIT ${take}`, { said: "text" })).map((r) => r.said);
  const [total, people, tools, sources, targets, accounts, last] = await Promise.all([
    count(db.LogEntry.where({ engagementId })),
    most("who", 200),
    most("tool", 50),
    most("source", 50),
    most("target", 100),
    most("account", 50),
    db.LogEntry.where({ engagementId, authorId: user.id, importId: null }).orderBy((l) => l.createdAt.desc()).select("tool", "source", "target", "account").first(),
  ]);
  return { total, people: people.sort((x, y) => x.localeCompare(y)), tools, sources, targets, accounts, last };
}

/** Every entry the filters leave, for a file. */
export async function allOfLog(engagementId: string, f: LogFilter) {
  return items(await db.LogEntry.where(await logWhere(engagementId, f)).orderBy([(l) => l.startedAt.asc(), (l) => l.id.asc()]).limit(LOG_MAX).with(include).all(), null);
}

// ---------------------------------------------------------------------------
// "Was this us?"

const AROUND = 100;

/** What was going on around a moment, and whether it was about an address. */
export async function logAround(engagementId: string, a: Reader, q: { at: string; minutes: number; address: string }) {
  const at = new Date(q.at).getTime();
  const [from, to] = [new Date(at - q.minutes * 60_000), new Date(at + q.minutes * 60_000)];
  const [during, open] = await Promise.all([
    db.LogEntry.where((l) => and(l.engagementId.eq(engagementId), l.startedAt.lte(to), or(l.startedAt.gte(from), l.endedAt.gte(from)))).orderBy(NEWEST).limit(2000).with(include).all(),
    db.LogEntry.where((l) => and(l.engagementId.eq(engagementId), l.endedAt.isNull(), l.startedAt.lt(from), l.startedAt.gte(new Date(from.getTime() - LOG_OPEN_HOURS * 3_600_000))))
      .orderBy(NEWEST)
      .limit(2000)
      .with(include)
      .all(),
  ]);
  const wanted = addressesIn(q.address);
  // Something that is no address, such as the name of a system.
  const words = q.address.trim().toLowerCase();
  const plain = !/[.:/]/.test(words);
  const about = (r: LogEntryRow) => {
    const said = [r.target, r.source, r.command];
    return said.some((s) => isAbout(s, wanted)) || (plain && [...said, r.description].some((s) => s.toLowerCase().includes(words)));
  };
  const asked = !!words;
  const matching = asked ? during.filter(about) : [];
  const running = asked ? open.filter(about) : open;
  const others = asked ? during.filter((r) => !matching.includes(r)) : during;
  const [before, after] = during.length
    ? [null, null]
    : await Promise.all([
        db.LogEntry.where((l) => and(l.engagementId.eq(engagementId), l.startedAt.lt(from), l.id.notIn(running.map((r) => r.id)))).orderBy(NEWEST).with(include).first(),
        db.LogEntry.where((l) => and(l.engagementId.eq(engagementId), l.startedAt.gt(to))).orderBy([(l) => l.startedAt.asc(), (l) => l.id.asc()]).with(include).first(),
      ]);
  const [m, o, r, b, n] = await Promise.all([matching, others, running, before ? [before] : [], after ? [after] : []].map((rows) => items(rows.slice(0, AROUND), a)));
  return {
    answer: answerFrom({ during: during.length, matching: asked ? matching.length : null, open: running.length, minutes: q.minutes }),
    matching: m!,
    others: o!,
    open: r!,
    before: b![0] ?? null,
    after: n![0] ?? null,
    /** How many of these aren't shown. */
    left: [matching, others, running].reduce((sum, rows) => sum + Math.max(0, rows.length - AROUND), 0),
  };
}

// ---------------------------------------------------------------------------
// Changing

/** An entry somebody may change: their own, or any for whoever leads the engagement. */
export async function changeableEntry(event: Parameters<typeof requireEngagement>[0], id: string) {
  const entry = await db.LogEntry.first({ id });
  if (!entry) return notFound("That entry");
  const a = await requireEngagement(event, entry.engagementId, "full", "That entry");
  await requireEngagement(event, entry.engagementId, "write");
  if (entry.authorId !== a.user.id && !a.canManage) deny("You can only change your own entries.");
  return { entry, user: a.user };
}

export async function changeLogEntry(id: string, engagementId: string, user: SessionUser, e: LogForm) {
  if (e.findingId && !(await count(db.Finding.where({ id: e.findingId, engagementId })))) throw createError({ statusCode: 400, statusMessage: "No such finding in this engagement." });
  there(await db.LogEntry.where({ id }).updateFirst({ ...textsOf(e), startedAt: new Date(e.startedAt), endedAt: e.endedAt ? new Date(e.endedAt) : null, tags: [...new Set(e.tags)], findingId: e.findingId ?? null, editedAt: new Date(), editedById: user.id }));
}

/** Reads a CSV file into the log. The same file twice adds nothing the second time. */
export async function importLog(engagementId: string, user: SessionUser, text: string, zone: string, clean = false) {
  const file = readLogFile(text, zone, new Date());
  if (!file.rows.length) throw createError({ statusCode: 400, statusMessage: file.problems[0]?.why ?? "There are no rows in this file." });
  const numbers = new Map((await db.Finding.where((f) => and(f.engagementId.eq(engagementId), f.number.isNotNull())).select("id", "number").all()).map((f) => [findingRef(f.number!).toLowerCase(), f.id]));
  const seen = new Map<string, number>();
  const importId = randomUUID();
  const { added, known } = await addToLog(
    engagementId,
    user,
    file.rows.map(({ finding, ...row }) => {
      const r = clean ? { ...row, ...cleanEntry(row).texts } : row;
      const same = JSON.stringify([r.startedAt, r.endedAt, r.who, r.tool, r.command, r.source, r.target, r.description]);
      const nth = (seen.get(same) ?? 0) + 1;
      seen.set(same, nth);
      return { ...r, findingId: numbers.get(finding.trim().toLowerCase().replace(/^.*(?=f-\d+$)/, "")) ?? null, key: `${same}${nth}` };
    }),
    { sender: "file", importId },
  );
  return { importId, added, known, problems: file.problems.length };
}

/** The files that were imported, the newest first. */
export async function logImports(engagementId: string, a: Reader) {
  const rows = await db.rows(
    sql`
      SELECT "importId", "authorId", count(*)::int AS "entries", min("createdAt") AS "at", min("startedAt") AS "first", max("startedAt") AS "last"
      FROM "LogEntry" WHERE "engagementId" = ${engagementId} AND "importId" IS NOT NULL
      GROUP BY "importId", "authorId" ORDER BY min("createdAt") DESC LIMIT 20`,
    { importId: "text", authorId: "text?", entries: "int", at: "date", first: "date", last: "date" },
  );
  const people = new Map((await db.User.where((u) => u.id.in(rows.flatMap((r) => r.authorId ?? []))).select("id", "name").all()).map((u) => [u.id, u.name]));
  return rows.map((r) => ({
    id: r.importId,
    entries: r.entries,
    by: people.get(r.authorId ?? "") ?? null,
    at: r.at.toISOString(),
    first: r.first.toISOString(),
    last: r.last.toISOString(),
    canRemove: a.canWrite && (r.authorId === a.user.id || a.canManage),
  }));
}

// ---------------------------------------------------------------------------
// Agents and tools

const agentItem = (r: LogItem, agent: SessionUser, own: boolean) => ({
  id: r.id,
  startedAt: r.startedAt,
  endedAt: r.endedAt,
  who: r.who,
  kind: r.author?.kind ?? null,
  app: r.app,
  ...textsOf(r),
  tags: r.tags,
  finding: r.finding,
  /** Whether you can finish it. */
  own: own && agentMay(agent, "log"),
});

/** Whether this agent wrote or added it, or a person through this same app or key. */
export const isFrom = (agent: SessionUser, r: { authorId: string | null; tokenId: string | null }) => (r.authorId === agent.id && !isOwnKey(agent)) || (!!agent.actsFor?.direct && r.authorId === agent.actsFor.id && r.tokenId === agent.tokenId);

export async function agentReadLog(agent: SessionUser, engagementId: string, q: z.infer<typeof agentLogQuery>) {
  await agentEngagement(agent, engagementId);
  const { rows, next } = await logPage(engagementId, q);
  const shown = await items(rows, null);
  return { entries: shown.map((e, i) => agentItem(e, agent, isFrom(agent, rows[i]!))), next };
}

const READABLE = "The whole team can read it. Leave that out next time, and ask a person on the team to take it out in the journal.";
const warnings = (entries: Partial<LogTexts>[]) =>
  entries.flatMap((e, i) => {
    const found = secretsIn(e);
    return found.length ? [`Entry ${i + 1} looks like it holds ${found.join(" and ")}. ${READABLE}`] : [];
  });

export async function agentLogActivity(agent: SessionUser, engagementId: string, body: AgentLogInput) {
  await agentEngagement(agent, engagementId, "log");
  const person = writerOf(agent);
  const done = await addToLog(engagementId, person ?? agent, body.entries, { sender: agent.id });
  const warned = warnings(body.entries).slice(0, 20);
  return {
    ...done,
    ...(warned.length && { warnings: warned }),
    // Sending something again is no news.
    audit: done.added ? ({ ...(person && { actor: person }), action: "logged_activity", entityType: "engagement", entityId: engagementId, engagementId, metadata: { entries: done.added } } satisfies AgentAudit) : null,
  };
}

/** What an agent hears when it submits a finding and hasn't logged anything lately. Without its entries the team can't answer whether an alert was theirs. */
export async function logReminder(agent: SessionUser, engagementId: string): Promise<string | null> {
  if (!agentMay(agent, "log")) return null;
  const senders = [agent.id, writerOf(agent)?.id].filter((x) => x !== undefined);
  const lately = await count(db.LogEntry.where((e) => and(e.engagementId.eq(engagementId), e.authorId.in(senders), e.createdAt.gt(new Date(Date.now() - 86_400_000)))));
  return lately ? null : "You have logged nothing in this engagement's activity log in the last 24 hours. If you sent anything to its targets, log it now with log_activity: one entry for each scan or round of requests, with the real times.";
}

/** Finishing an entry that was started: when it ended, what came of it and which finding it led to. */
export async function agentFinishEntry(agent: SessionUser, engagementId: string, entryId: string, body: z.infer<typeof agentLogPatchSchema>) {
  await agentEngagement(agent, engagementId, "log");
  const entry = await db.LogEntry.first({ id: entryId, engagementId });
  if (!entry) return notFound("That entry");
  if (!isFrom(agent, entry)) deny("You can only end your own entries.");
  // Null: it still runs after all. Left out: it stays as it was.
  const endedAt = body.endedAt === undefined ? undefined : body.endedAt ? new Date(body.endedAt) : null;
  const why = whyNotThen(entry.startedAt, endedAt === undefined ? entry.endedAt : endedAt);
  if (why) throw createError({ statusCode: 400, statusMessage: `endedAt: ${why}` });
  await checkFindings(engagementId, [body.findingId]);
  there(await db.LogEntry.where({ id: entryId }).updateFirst({ ...body, endedAt }));
  const person = writerOf(agent);
  const found = secretsIn(body);
  return {
    id: entryId,
    ...(found.length && { warnings: [`This looks like it holds ${found.join(" and ")}. ${READABLE}`] }),
    audit: { ...(person && { actor: person }), action: "changed_log", entityType: "engagement", entityId: engagementId, engagementId, metadata: { entry: entryId } } satisfies AgentAudit,
  };
}
