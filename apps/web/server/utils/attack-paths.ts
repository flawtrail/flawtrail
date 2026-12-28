import { ATTACK_PATHS, SEVERITIES, findingRef, showsAttackPaths, type DocNode } from "@flawtrail/core";
import { and, type CollectionRowOf, count, each, sql } from "@flawtrail/db";
import { z } from "zod";

// Attack paths: the steps from a first foothold to what it led to, each with
// the finding that made it possible. They belong to the team. Owners read them
// in the delivered report, like the rest of what the team writes.

export const MAX_PATHS = 50;

export const attackPathInput = z.object({
  title: z.string().trim().min(1, "Enter a name for the path.").max(200),
  severity: z.enum(SEVERITIES),
  outcome: z.string().trim().max(500).default(""),
  inReport: z.boolean().default(true),
  steps: z
    .array(
      z
        .object({ findingId: z.string().max(64).nullable().default(null), title: z.string().trim().max(300).default(""), text: z.string().trim().max(5000).default("") })
        .refine((s) => s.title || s.findingId, "Choose a finding or describe the step."),
    )
    .min(1, "A path needs at least one step.")
    .max(30),
});
export type AttackPathInput = z.infer<typeof attackPathInput>;

const include = db.AttackPath.fragment((a) => a.include("steps", (at) => at.orderBy((x) => x.order.asc()).include("finding", (f) => f.select("id", "number", "title", "severity", "state"))));

const show = (p: CollectionRowOf<ReturnType<typeof include>>) => ({
  id: p.id,
  title: p.title,
  severity: p.severity,
  outcome: p.outcome,
  inReport: p.inReport,
  source: p.source,
  updatedAt: p.updatedAt.toISOString(),
  steps: p.steps.map((s) => ({ id: s.id, title: s.title, text: s.text, finding: s.finding && { id: s.finding.id, ref: s.finding.number ? findingRef(s.finding.number) : null, title: s.finding.title, severity: s.finding.severity, state: s.finding.state } })),
});

export async function attackPathsOf(engagementId: string) {
  const [paths, sections] = await Promise.all([
    db.AttackPath.where({ engagementId }).orderBy([(a) => a.order.asc(), (a) => a.createdAt.asc()]).with(include).all(),
    db.ReportSection.where({ engagementId }).orderBy((r) => r.order.asc()).select("id", "title", "content").all(),
  ]);
  const section = sections.find((s) => showsAttackPaths(s.content as DocNode | null));
  return {
    items: paths.map(show),
    /** Where the report shows them, or null when it doesn't yet. */
    section: section ? { id: section.id, title: section.title } : null,
  };
}

/** The path, for someone who may change it. */
export async function requireAttackPath(event: Parameters<typeof requireEngagement>[0], id: string) {
  const path = await db.AttackPath.first({ id });
  if (!path) notFound("That attack path");
  return { ...(await requireEngagement(event, path.engagementId, "write", "That attack path")), path };
}

/** The steps as rows. A finding of another engagement is refused, so nobody learns its title this way. */
export async function stepRows(engagementId: string, steps: AttackPathInput["steps"]) {
  const ids = [...new Set(steps.flatMap((s) => s.findingId ?? []))];
  if ((await count(db.Finding.where((f) => and(f.id.in(ids), f.engagementId.eq(engagementId))))) !== ids.length) throw createError({ statusCode: 409, statusMessage: "One of the findings is no longer in this engagement. Reload the page and try again." });
  return steps.map((s, order) => ({ ...s, order }));
}

/** What the report shows them with. */
export const attackPathSection = (): DocNode => ({ type: "doc", content: [{ type: "componentBlock", attrs: { name: ATTACK_PATHS, props: {} } }] });

/** The paths a finding is a step of. */
export async function attackPathsWith(findingId: string) {
  const paths = await db.AttackPath.where((a) => a.steps.some({ findingId })).orderBy([(a) => a.order.asc(), (a) => a.createdAt.asc()]).select("id", "title", "severity").include("steps", (a) => a.orderBy((at) => at.order.asc()).select("findingId")).all();
  return paths.map(({ steps, ...p }) => ({ ...p, step: steps.findIndex((s) => s.findingId === findingId) + 1, of: steps.length }));
}

export interface ProposedPath extends Pick<AttackPathInput, "title" | "severity" | "outcome"> {
  fingerprint: string;
  /** `finding`: the fingerprint of the finding behind the step. */
  steps: { title: string; text: string; finding: string | null }[];
}

/**
 * Adds the attack paths an import came with. They stay out of the report until
 * someone puts them in, and the same file again adds nothing. Says how many
 * are new.
 */
export async function proposeAttackPaths(o: { engagementId: string; userId: string; source: string }, proposed: ProposedPath[]): Promise<number> {
  if (!proposed.length) return 0;
  const { engagementId } = o;
  const findings = await db.Finding.where((f) => and(f.engagementId.eq(engagementId), f.fingerprint.in([...new Set(proposed.flatMap((p) => p.steps.flatMap((s) => s.finding ?? [])))]), f.state.neq("dismissed")))
    .orderBy((f) => f.createdAt.desc())
    .select("id", "fingerprint")
    .all();
  const byFingerprint = new Map(findings.map((f) => [f.fingerprint, f.id]));
  return db.transaction(async (tx) => {
    // Two people importing the same file at the same moment.
    await tx.run(sql`SELECT 1 FROM "Engagement" WHERE id = ${engagementId} FOR UPDATE`);
    const there = await tx.AttackPath.where({ engagementId }).select("fingerprint", "order").all();
    const known = new Set(there.map((p) => p.fingerprint));
    let order = Math.max(-1, ...there.map((p) => p.order));
    let added = 0;
    for (const { fingerprint, steps, ...path } of proposed) {
      if (known.has(fingerprint) || there.length + added >= MAX_PATHS) continue;
      known.add(fingerprint);
      added++;
      await tx.AttackPath.create({ ...path, engagementId, fingerprint, source: o.source, inReport: false, order: ++order, createdById: o.userId, steps: each(steps.map((s, i) => ({ title: s.title, text: s.text, findingId: (s.finding && byFingerprint.get(s.finding)) || null, order: i }))) });
    }
    return added;
  });
}
