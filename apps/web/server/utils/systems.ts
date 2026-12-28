import { CRITICALITIES, OWNER_ROLES, SYSTEM_KINDS, SYSTEM_KEY_PATTERN, emptyCounts, type SeverityCounts } from "@flawtrail/core";
import { only, sql } from "@flawtrail/db";
import { z } from "zod";
import type { SessionUser } from "./auth";
import type { PartyRef } from "./parties";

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
  /** Tested again after so many months; 0: never, null: as often as the organisation says. */
  retestMonths: z.number().int().min(0).max(120).nullable(),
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
  retestMonths: systemFields.retestMonths.default(null),
});

/** People and groups. */
export const ownersSchema = z
  .array(partySchema.extend({ role: z.enum(OWNER_ROLES) }))
  .max(30)
  .refine((list) => new Set(list.map((o) => `${o.kind} ${o.id}`)).size === list.length, "Someone is listed twice.");

/** Those of these systems that this person can see and that belong to this customer (null: the organisation itself), as whatever they go into does. */
export async function visibleSystems(user: SessionUser, ids: (string | null | undefined)[], customerId: string | null): Promise<{ id: string; key: string }[]> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  return wanted.length ? db.System.where((s) => s.id.in(wanted)).where(systemScope(user)).where({ customerId }).select("id", "key").all() : [];
}

/** The same, when all of them must be there. A system somebody can't see looks like one that doesn't exist. */
export async function requireSystems(user: SessionUser, ids: (string | null | undefined)[], customerId: string | null): Promise<{ id: string; key: string }[]> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  const found = await visibleSystems(user, wanted, customerId);
  if (found.length === wanted.length) return found;
  const missing = wanted.filter((id) => !found.some((s) => s.id === id));
  const elsewhere = await db.System.where((s) => s.id.in(missing)).where(systemScope(user)).select("name").first();
  throw createError({ statusCode: 400, statusMessage: elsewhere ? `${elsewhere.name} doesn't belong to the same customer as the engagement. Choose another system.` : found.length ? "One of the systems doesn't exist." : "That system doesn't exist." });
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
  const open = sql`status = ANY(${OPEN_REMEDIATION}::text[])`;
  const rows = await db.rows(
    sql`
      SELECT "systemId", ${perSeverity(open)},
        count(*) FILTER (WHERE ${open} AND "dueAt" < ${new Date()})::int AS overdue,
        count(*) FILTER (WHERE status = 'risk_accepted')::int AS accepted
      FROM ${only("Finding", await findingScope(user))}
      WHERE "systemId" = ANY(${systemIds}::text[]) AND "releasedAt" IS NOT NULL
      GROUP BY 1`,
    { systemId: "text", ...PER_SEVERITY, overdue: "int", accepted: "int" },
  );
  for (const { systemId, overdue, accepted, ...open } of rows) out.set(systemId, { open, overdue, accepted });
  return out;
}

/** Owners are active people and groups, who may know of the system's customer (null: the organisation itself). */
export const requireOwners = (user: SessionUser, owners: PartyRef[], customerId: string | null) =>
  requireParties(user, owners, customerId, customerId ? "Owners must be active people or groups at this customer, or in your organisation with access to it." : "Owners must be active people or groups in your organisation.");

/** Whether this person decides who works on a system: whoever manages systems, its owners, and the contacts at the customer it belongs to. Only the first also decides who owns it. */
export const mayAddTechnical = async (user: SessionUser, systemId: string): Promise<boolean> =>
  can(user, "systems.manage") || isContact(user) || (can(user, "remediation.manage") && (await ownerRoleOn(user, systemId)) === "owner");
