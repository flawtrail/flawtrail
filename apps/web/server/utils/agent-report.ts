import { createHash } from "node:crypto";
import { OPEN_ENGAGEMENTS, defaultReportSections, docPlainText, type DocNode } from "@flawtrail/core";
import { and, type Db, everything, type Row, there } from "@flawtrail/db";
import { normalizeDocument } from "@flawtrail/editor/collab";
import type { z } from "zod";
import type { AgentAudit } from "./agent";
import { isBlank, textForAgent, writeForAgent, type Written } from "./agent-text";
import type { agentNewSectionSchema, agentSectionSchema } from "./agent-tools";
import type { SessionUser } from "./auth";
import { steadyJson } from "./findings";
import { languages } from "./languages";
import { sayError } from "./say";

// What an agent does with the report around the findings: it reads the sections, writes in
// one, says what it is, and adds one. Only with the permission "Edit the report", only until the report is
// delivered, and never where AI is turned off. It can't delete, move or rename a section,
// and it can't deliver.
//
// It writes in the live document, so whoever has the section open sees it arrive. What was
// there is kept as a version, people see who changed what, and whoever delivers the report
// is told about what nobody has read (utils/report-sections.ts).

type Tx = Db;

const OPEN = new Set<string>(OPEN_ENGAGEMENTS);
/** All the texts of a report in one answer. What is over it is asked for by itself. */
const ANSWER_MAX = 200_000;

/** The same as long as nobody changes the text. What a person does elsewhere in the report is of no concern. */
const revisionOfSection = (doc: DocNode): string => createHash("sha256").update(isBlank(doc) ? "" : steadyJson(doc)).digest("base64url").slice(0, 16);

/** What a new report says about what somebody has to write, with or without the TODO around it: older reports have none. */
const guide = (doc: DocNode) => docPlainText(doc).trim().replace(/^\[TODO: ([^]*)\]$/, "$1");
const guides = (lang: string) => defaultReportSections(lang).filter((s) => docPlainText(s.content).includes("[TODO: ")).map((s) => guide(s.content));
/** Whether nothing but that is there. In any language, because the report may have got another one since. */
const isGuide = (doc: DocNode): boolean => { const text = guide(doc); return !!text && languages().some((l) => guides(l.code).includes(text)); };

/** Why nobody but people changes this report now, or null. */
function shut(e: Pick<Row<"Engagement">, "status">): string | null {
  return OPEN.has(e.status) ? null : `This engagement is ${e.status}, so its report can't be changed. Tell the team what should be different. They can change it and deliver a new version.`;
}

/** The engagement, for an agent that may work on its report. */
async function reportFor(agent: SessionUser, id: string, writes: boolean, what?: string): Promise<Row<"Engagement">> {
  const { engagement } = await agentEngagement(agent, id, undefined, what);
  assertAgentMay(agent, "report");
  if (!(await mayEditReport(agent, engagement))) agentError(403, "AI is turned off for this engagement, so only people work on its report.");
  if (!writes) return engagement;
  const no = shut(engagement);
  if (no) agentError(409, no);
  await agentEngagement(agent, id, "report", what);
  await throttleKey(`agent-report:${agent.id}`, { limit: 120, windowMs: 60 * 60_000, lockMs: 60_000 });
  return engagement;
}

const show = (s: { id: string; title: string; role: string }, doc: DocNode) => {
  const { markdown, kept } = textForAgent(doc);
  return {
    sectionId: s.id,
    title: s.title,
    role: s.role,
    text: markdown,
    /** What the {{keep n}} in the text stand for. */
    keeps: kept.map((k) => k.label),
    revision: revisionOfSection(doc),
    /** The text only says what belongs here: nobody has written it yet. */
    ...(isGuide(doc) && { guideOnly: true }),
  };
};

export async function agentReadReport(agent: SessionUser, engagementId: string, sectionId?: string) {
  const e = await reportFor(agent, engagementId, false);
  await collabRooms.flush(`report:${engagementId}`);
  const rows = await db.ReportSection.where((r) => and(r.engagementId.eq(engagementId), sectionId ? r.id.eq(sectionId) : everything())).orderBy((r) => r.order.asc()).select("id", "title", "role", "content").all();
  if (sectionId && !rows.length) throw sayError(404, "missing.section");
  const unread = await unreadSections(engagementId);
  const writable = await assertedOr(async () => {
    const no = shut(e);
    if (no) agentError(409, no);
    await assertAgentCanWrite(agent, await agentEngagement(agent, engagementId), e);
  });
  let size = 0;
  return {
    engagementId,
    title: e.title,
    language: e.language,
    canWrite: !writable,
    ...(writable && { why: writable }),
    sections: rows.map((s) => {
      const { text, ...rest } = show(s, normalizeDocument(s.content));
      size += text.length;
      // The first one is always there, also when it is as long as that by itself.
      const fits = size <= ANSWER_MAX || size === text.length;
      const change = unread.get(s.id);
      return { ...rest, text: fits ? text : null, ...(!fits && { note: "Too long to include here. Get this section by its id." }), ...(change && { changedBy: change.via || change.by, waitsToBeRead: true }) };
    }),
    audit: { action: "fetched_report", entityType: "engagement", entityId: e.id, engagementId: e.id, metadata: { code: e.code, title: e.title } } satisfies AgentAudit,
  };
}

/** Why it can't, as a sentence, or null when it can. */
async function assertedOr(check: () => Promise<void>): Promise<string | null> {
  try {
    await check();
    return null;
  } catch (e) {
    return (e as { statusMessage?: string }).statusMessage ?? "You can't change this report.";
  }
}

const STALE = Symbol("stale");

/** Whose words it is, for the version and the activity. */
export const authorOf = (agent: SessionUser) => {
  const person = writerOf(agent);
  return { id: (person ?? agent).id, via: person ? agent.actsFor!.app : "", actor: person ? { actor: person } : {} };
};

/** Under the lock: nobody delivered it or locked it away since. */
async function assertStillOpen(tx: Tx, agent: SessionUser, engagementId: string) {
  const e = there(await tx.Engagement.first({ id: engagementId }));
  const no = e.lock ? lockWords(e.lock) : shut(e);
  if (no) agentError(409, no);
  if (!(await mayEditReport(agent, e))) agentError(403, "AI is turned off for this engagement, so only people work on its report.");
}

const list = (names: readonly string[]) => new Intl.ListFormat("en-GB").format(names);

export async function writeSection(agent: SessionUser, sectionId: string, { revision, text, role, mode }: z.infer<typeof agentSectionSchema>) {
  if (text === undefined && role === undefined) agentError(400, "Send text, role or both.");
  const known = await db.ReportSection.where({ id: sectionId }).select("engagementId").first();
  if (!known) throw sayError(404, "missing.section");
  const { engagementId } = known;
  await reportFor(agent, engagementId, true, "That section");
  const author = authorOf(agent);
  const room = `report:${engagementId}`;

  let written: Written | null = null;
  let other: { from: string; to: string } | null = null;
  const done = await collabRooms
    .change(room, {
      async change(tx, now) {
        await assertStillOpen(tx, agent, engagementId);
        const was = now[sectionId];
        if (!was) throw sayError(404, "missing.section");
        if (revisionOfSection(was) !== revision) throw STALE;
        const had = there(await tx.ReportSection.where({ id: sectionId }).select("role").first()).role;
        if (role !== undefined && role !== had) {
          there(await tx.ReportSection.where({ id: sectionId }).updateFirst({ role }));
          other = { from: had, to: role };
        }
        if (text === undefined) return {};
        const made = mode === "append" ? writeForAgent(text, null) : writeForAgent(text, was);
        const doc = mode === "append" ? after(was, made.doc) : made.doc;
        if (steadyJson(doc) === steadyJson(was)) return {};
        written = { ...made, doc };
        await keepSection(tx, sectionId, "before");
        return { [sectionId]: doc };
      },
      async done(tx) {
        if (written) await keepSection(tx, sectionId, "agent", author.id, author.via);
        return tx.ReportSection.where({ id: sectionId }).select("id", "title", "role", "content").first().then(there);
      },
    })
    .catch(async (e) => {
      if (e === STALE) changedSince("section", (await agentReadReport(agent, engagementId, sectionId)).sections[0]!);
      throw refused(e);
    });
  if (!done) throw sayError(404, "missing.section");

  const now = done.result;
  const w = written as Written | null;
  const said = other as { from: string; to: string } | null;
  const changed = [
    w ? "Changed. The text from before is kept, and people see what you changed before the report is delivered." : "",
    said ? (said.to ? `The section is now marked as ${said.to}.` : "The section has no role any more.") : "",
  ].filter(Boolean);
  const notes = [
    w?.putBack.length ? `You didn't mention ${list(w.putBack)}, so ${w.putBack.length === 1 ? "it is" : "they are"} still there.` : "",
    w?.gone.length ? `${list(w.gone)} went with its sentence.` : "",
  ];
  return {
    ...show(now, normalizeDocument(now.content)),
    engagementId,
    changed: changed.length > 0,
    message: [...(changed.length ? changed : ["It already says that, so nothing was changed."]), ...notes].filter(Boolean).join(" "),
    audit: (changed.length ? { ...author.actor, action: "edited_report", entityType: "engagement", entityId: engagementId, engagementId, metadata: { section: now.title, ...(said && { role: said }) } } : null) as AgentAudit | null,
  };
}

/** One text under the other. Empty lines at the end of the first aren't kept. */
function after(first: DocNode, second: DocNode): DocNode {
  const blocks = [...(first.content ?? [])];
  while (blocks.length && blocks.at(-1)!.type === "paragraph" && !blocks.at(-1)!.content?.length) blocks.pop();
  return normalizeDocument({ type: "doc", content: [...blocks, ...(second.content ?? [])] });
}

export async function addSection(agent: SessionUser, engagementId: string, { title, text, role, after }: z.infer<typeof agentNewSectionSchema>) {
  await reportFor(agent, engagementId, true);
  const author = authorOf(agent);
  let id = "";
  const done = await collabRooms
    .change(`report:${engagementId}`, {
      async change(tx, now) {
        await assertStillOpen(tx, agent, engagementId);
        if (after && after !== "start" && !now[after]) agentError(404, "after: that section doesn't exist. Call get_report for the ids.");
        const { doc } = writeForAgent(text, null);
        const made = await insertSection(tx, engagementId, { title, role }, (all) => (after === "start" ? 0 : after ? all.findIndex((s) => s.id === after) + 1 : all.length));
        id = made.id;
        return { [id]: doc };
      },
      async done(tx) {
        await keepSection(tx, id, "agent", author.id, author.via);
        return tx.ReportSection.where({ id }).select("id", "title", "role", "content").first().then(there);
      },
    })
    .catch((e) => {
      throw refused(e);
    });
  if (!done) return agentError(404, "That engagement doesn't exist or was deleted.");
  return {
    ...show(done.result, normalizeDocument(done.result.content)),
    engagementId,
    message: "Added. People see that you wrote it before the report is delivered.",
    audit: { ...author.actor, action: "edited_report", entityType: "engagement", entityId: engagementId, engagementId, metadata: { added: title } } as AgentAudit,
  };
}
