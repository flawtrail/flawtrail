import { findingRef } from "@flawtrail/core";
import { and, type CollectionRowOf, count, type Row, there, type Where } from "@flawtrail/db";
import { z } from "zod";
import type { ActivityInput } from "./activity";
import type { AgentAudit } from "./agent";
import type { agentLeadChangeSchema, agentLeadSchema } from "./agent-tools";
import type { SessionUser } from "./auth";

// Leads: what is worth a look and isn't a finding yet. Entries in the journal
// of an engagement that are open until somebody on the team is done with them,
// whoever wrote them. For the team only, and never in the report.

export const leadPatchSchema = z
  .object({ done: z.boolean(), outcome: z.string().trim().max(2000), findingId: z.string().max(64).nullable() })
  .partial()
  .refine((b) => Object.keys(b).length > 0, "Nothing to change. Send done, outcome or findingId.");

export const OPEN_LEADS: Where<"EngagementNote"> = (e) => and(e.kind.eq("lead"), e.doneAt.isNull());
export const openLeads = (engagementId: string) => count(db.EngagementNote.where({ engagementId }).where(OPEN_LEADS));

/** What a note is about, when that is a finding in the same engagement. */
export async function findingOfNote(engagementId: string, findingId: string | null | undefined): Promise<string | null> {
  if (!findingId) return null;
  const f = await db.Finding.where({ id: findingId, engagementId }).select("id").first();
  if (!f) throw sayError(400, "agent.notInEngagement");
  return f.id;
}

const leadAudit = (action: "added_lead" | "changed_lead", l: Pick<Row<"EngagementNote">, "engagementId" | "findingId">, metadata: Record<string, unknown>): Omit<ActivityInput, "actor"> => ({ action, entityType: "engagement", entityId: l.engagementId, engagementId: l.engagementId, findingId: l.findingId, metadata });

export async function addLead(author: SessionUser, engagementId: string, body: string) {
  const lead = await db.EngagementNote.create({ engagementId, authorId: author.id, kind: "lead", body });
  return { lead, audit: leadAudit("added_lead", lead, { chars: body.length }) };
}

/** Say what came of a lead, finish it or open it again. One that became a finding is done, unless they say otherwise. */
export async function changeLead(lead: Row<"EngagementNote">, b: z.infer<typeof leadPatchSchema>) {
  const findingId = b.findingId === undefined ? undefined : await findingOfNote(lead.engagementId, b.findingId);
  const done = b.done ?? (findingId ? true : undefined);
  const after = there(await db.EngagementNote.where({ id: lead.id }).updateFirst({ outcome: b.outcome, findingId, ...(done !== undefined && { doneAt: done ? (lead.doneAt ?? new Date()) : null }) }));
  return { lead: after, audit: leadAudit("changed_lead", after, { done: !!after.doneAt }) };
}

// ---------------------------------------------------------------------------
// Agents and tools

const leadInclude = db.EngagementNote.fragment((e) => e.include("author", (u) => u.select("name", "kind")).include("finding", (f) => f.select("id", "number", "title")));
const leadItem = (l: CollectionRowOf<ReturnType<typeof leadInclude>>) => ({
  id: l.id,
  text: l.body,
  done: !!l.doneAt,
  outcome: l.outcome || null,
  finding: l.finding && { id: l.finding.id, ref: l.finding.number ? findingRef(l.finding.number) : null, title: l.finding.title },
  by: l.author,
  createdAt: l.createdAt.toISOString(),
  doneAt: l.doneAt?.toISOString() ?? null,
});

/** The open ones, or those somebody is done with. The newest first. */
export async function agentListLeads(agent: SessionUser, engagementId: string, done = false) {
  await agentEngagement(agent, engagementId);
  const rows = await db.EngagementNote.where((e) => and(e.engagementId.eq(engagementId), e.kind.eq("lead"), done ? e.doneAt.isNotNull() : e.doneAt.isNull())).orderBy((e) => e.createdAt.desc()).limit(200).with(leadInclude).all();
  return rows.map(leadItem);
}

export async function agentAddLead(agent: SessionUser, engagementId: string, body: z.infer<typeof agentLeadSchema>) {
  await agentEngagement(agent, engagementId, "log");
  const person = writerOf(agent);
  const { lead, audit } = await addLead(person ?? agent, engagementId, body.text);
  return { leadId: lead.id, createdAt: lead.createdAt.toISOString(), audit: { ...audit, ...(person && { actor: person }) } satisfies AgentAudit };
}

export async function agentChangeLead(agent: SessionUser, leadId: string, body: z.infer<typeof agentLeadChangeSchema>) {
  const before = await db.EngagementNote.first({ id: leadId, kind: "lead" });
  if (!before) throw sayError(404, "missing.lead");
  await agentEngagement(agent, before.engagementId, "log", "That lead");
  const { lead, audit } = await changeLead(before, leadPatchSchema.parse(body));
  const person = writerOf(agent);
  return { leadId: lead.id, done: !!lead.doneAt, outcome: lead.outcome || null, findingId: lead.findingId, audit: { ...audit, ...(person && { actor: person }) } satisfies AgentAudit };
}
