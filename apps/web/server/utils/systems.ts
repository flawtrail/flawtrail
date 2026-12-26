import { CRITICALITIES, SYSTEM_KINDS, SYSTEM_KEY_PATTERN, emptyCounts, isSeverity, type SeverityCounts } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import { z } from "zod";
import type { SessionUser } from "./auth";

// Systems: what gets tested, who owns it, and its open risk.

const systemFields = {
  key: z.string().trim().toUpperCase().regex(SYSTEM_KEY_PATTERN, "Use 2–10 capital letters or digits, starting with a letter, like PAY or CRM2"),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000),
  kind: z.enum(SYSTEM_KINDS),
  criticality: z.enum(CRITICALITIES),
  dataLabel: z.string().max(60),
  environment: z.string().trim().max(60),
  url: z.string().trim().max(500),
  tags: z.array(z.string().trim().min(1).max(40)).max(30),
  fields: z.record(z.string(), z.unknown()),
};

/** Edits: only what is sent changes (no defaults, which .partial() would keep). */
export const systemPatchSchema = z.object(systemFields).partial();

export const systemInputSchema = z.object({
  ...systemFields,
  description: systemFields.description.default(""),
  kind: systemFields.kind.default("web_app"),
  criticality: systemFields.criticality.default("medium"),
  dataLabel: systemFields.dataLabel.default("internal"),
  environment: systemFields.environment.default("production"),
  url: systemFields.url.default(""),
  tags: systemFields.tags.default([]),
  fields: systemFields.fields.default({}),
});

export const ownersSchema = z.array(z.object({ userId: z.string().max(64), role: z.enum(["owner", "technical"]) })).max(30);

/** Those of these systems that this person can see and that belong to this customer (null: the organisation itself), as whatever they go into does. */
export async function visibleSystems(user: SessionUser, ids: (string | null | undefined)[], customerId: string | null): Promise<{ id: string; key: string }[]> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  return wanted.length ? prisma.system.findMany({ where: { AND: [{ id: { in: wanted } }, systemScope(user), { customerId }] }, select: { id: true, key: true } }) : [];
}

/** The same, when all of them must be there. A system somebody can't see looks like one that doesn't exist. */
export async function requireSystems(user: SessionUser, ids: (string | null | undefined)[], customerId: string | null): Promise<{ id: string; key: string }[]> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  const found = await visibleSystems(user, wanted, customerId);
  if (found.length === wanted.length) return found;
  const missing = wanted.filter((id) => !found.some((s) => s.id === id));
  const elsewhere = await prisma.system.findFirst({ where: { AND: [{ id: { in: missing } }, systemScope(user)] }, select: { name: true } });
  throw createError({ statusCode: 400, statusMessage: elsewhere ? `${elsewhere.name} belongs to somebody else than the engagement. Choose a system of the same customer.` : found.length ? "One of the systems doesn't exist." : "That system doesn't exist." });
}

export interface SystemRisk {
  open: SeverityCounts;
  overdue: number;
  accepted: number;
}

/** Open released findings per system, as far as this person sees them. */
export async function systemRisk(user: SessionUser, systemIds: string[]): Promise<Map<string, SystemRisk>> {
  const out = new Map<string, SystemRisk>(systemIds.map((id) => [id, { open: emptyCounts(), overdue: 0, accepted: 0 }]));
  if (!systemIds.length) return out;
  const rows = await prisma.finding.findMany({
    where: { AND: [await findingScope(user), { systemId: { in: systemIds }, releasedAt: { not: null }, status: { in: ["open", "in_progress", "ready_for_retest", "risk_accepted"] } }] },
    select: { systemId: true, severity: true, status: true, dueAt: true },
  });
  const now = Date.now();
  for (const f of rows) {
    const r = out.get(f.systemId!)!;
    if (f.status === "risk_accepted") {
      r.accepted++;
      continue;
    }
    if (isSeverity(f.severity)) r.open[f.severity]++;
    if (f.dueAt && f.dueAt.getTime() < now) r.overdue++;
  }
  return out;
}

/** Owners must be active people, who may know of the system's customer (null: the organisation itself). */
export async function validOwners(owners: z.infer<typeof ownersSchema>, customerId: string | null) {
  const ids = [...new Set(owners.map((o) => o.userId))];
  if (ids.length !== owners.length) throw createError({ statusCode: 400, statusMessage: "Someone is listed twice." });
  const users = await prisma.user.findMany({ where: { AND: [{ id: { in: ids }, isActive: true, kind: "human" }, peopleFor(customerId)] }, select: { id: true, name: true } });
  if (users.length !== ids.length) throw createError({ statusCode: 400, statusMessage: customerId ? "Owners must be active people who work at this customer or for it." : "Owners must be active people of your own organisation." });
  return users;
}
