import { ATTACK_PATHS, SEVERITIES, findingRef, showsAttackPaths, type DocNode } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import { z } from "zod";

// Attack paths: the steps from a first foothold to what it led to, each with
// the finding that made it possible. They belong to the team. Owners read them
// in the delivered report, like the rest of what the team writes.

export const MAX_PATHS = 50;

export const attackPathInput = z.object({
  title: z.string().trim().min(1, "Give the path a name.").max(200),
  severity: z.enum(SEVERITIES),
  outcome: z.string().trim().max(500).default(""),
  inReport: z.boolean().default(true),
  steps: z
    .array(
      z
        .object({ findingId: z.string().max(64).nullable().default(null), title: z.string().trim().max(300).default(""), text: z.string().trim().max(5000).default("") })
        .refine((s) => s.title || s.findingId, "Choose a finding, or say what happens in this step."),
    )
    .min(1, "A path needs at least one step.")
    .max(30),
});
export type AttackPathInput = z.infer<typeof attackPathInput>;

const include = {
  steps: { orderBy: { order: "asc" }, include: { finding: { select: { id: true, number: true, title: true, severity: true, state: true } } } },
} satisfies Prisma.AttackPathInclude;

const show = (p: Prisma.AttackPathGetPayload<{ include: typeof include }>) => ({
  id: p.id,
  title: p.title,
  severity: p.severity,
  outcome: p.outcome,
  inReport: p.inReport,
  source: p.source,
  updatedAt: p.updatedAt.toISOString(),
  steps: p.steps.map((s) => ({ id: s.id, title: s.title, text: s.text, finding: s.finding && { id: s.finding.id, ref: s.finding.number ? findingRef(s.finding.number) : null, title: s.finding.title, severity: s.finding.severity, state: s.finding.state } })),
});
export type AttackPathItem = ReturnType<typeof show>;

export async function attackPathsOf(engagementId: string) {
  const [paths, sections] = await Promise.all([
    prisma.attackPath.findMany({ where: { engagementId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }], include }),
    prisma.reportSection.findMany({ where: { engagementId }, orderBy: { order: "asc" }, select: { id: true, title: true, content: true } }),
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
  const path = await prisma.attackPath.findUnique({ where: { id } });
  if (!path) notFound("That attack path");
  return { ...(await requireEngagement(event, path.engagementId, "write", "That attack path")), path };
}

/** The steps as rows. A finding of another engagement is refused, so nobody learns its title this way. */
export async function stepRows(engagementId: string, steps: AttackPathInput["steps"]) {
  const ids = [...new Set(steps.flatMap((s) => s.findingId ?? []))];
  if ((await prisma.finding.count({ where: { id: { in: ids }, engagementId } })) !== ids.length) throw createError({ statusCode: 409, statusMessage: "One of the findings isn't in this engagement any more. Reload and try again." });
  return steps.map((s, order) => ({ ...s, order }));
}

/** What the report shows them with. */
export const attackPathSection = (): DocNode => ({ type: "doc", content: [{ type: "componentBlock", attrs: { name: ATTACK_PATHS, props: {} } }] });

/** The paths a finding is a step of. */
export async function attackPathsWith(findingId: string) {
  const paths = await prisma.attackPath.findMany({ where: { steps: { some: { findingId } } }, orderBy: [{ order: "asc" }, { createdAt: "asc" }], select: { id: true, title: true, severity: true, steps: { orderBy: { order: "asc" }, select: { findingId: true } } } });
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
  const findings = await prisma.finding.findMany({
    where: { engagementId, fingerprint: { in: [...new Set(proposed.flatMap((p) => p.steps.flatMap((s) => s.finding ?? [])))] }, state: { not: "dismissed" } },
    orderBy: { createdAt: "desc" },
    select: { id: true, fingerprint: true },
  });
  const byFingerprint = new Map(findings.map((f) => [f.fingerprint, f.id]));
  return prisma.$transaction(async (tx) => {
    // Two people importing the same file at the same moment.
    await tx.$queryRaw`SELECT 1 FROM "Engagement" WHERE id = ${engagementId} FOR UPDATE`;
    const there = await tx.attackPath.findMany({ where: { engagementId }, select: { fingerprint: true, order: true } });
    const known = new Set(there.map((p) => p.fingerprint));
    let order = Math.max(-1, ...there.map((p) => p.order));
    let added = 0;
    for (const { fingerprint, steps, ...path } of proposed) {
      if (known.has(fingerprint) || there.length + added >= MAX_PATHS) continue;
      known.add(fingerprint);
      added++;
      await tx.attackPath.create({
        data: { ...path, engagementId, fingerprint, source: o.source, inReport: false, order: ++order, createdById: o.userId, steps: { create: steps.map((s, i) => ({ title: s.title, text: s.text, findingId: (s.finding && byFingerprint.get(s.finding)) || null, order: i })) } },
      });
    }
    return added;
  });
}
