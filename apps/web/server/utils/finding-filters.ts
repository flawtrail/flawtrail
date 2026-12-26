import { REMEDIATION_STATUSES, SEVERITIES } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import { z } from "zod";
import type { SessionUser } from "./auth";

// The filters of the findings list, shared with its CSV export so both
// return the same findings.

export const findingFilterQuery = z.object({
  severity: z.string().max(100).optional(),
  /** "open" (open, in progress, ready for retest) or a comma list of remediation statuses */
  status: z.string().max(200).optional(),
  state: z.string().max(200).optional(),
  system: z.string().max(64).optional(),
  engagement: z.string().max(64).optional(),
  customer: customerFilter,
  /** mine: assigned to me to fix · owned: on systems I own · retest: waiting for a retest I can do · accepted: risk accepted */
  scope: z.enum(["all", "mine", "owned", "retest", "accepted"]).default("all"),
  overdue: z.enum(["1"]).optional(),
  released: z.enum(["0", "1"]).optional(),
  q: z.string().trim().max(200).optional(),
});
export type FindingFilters = z.infer<typeof findingFilterQuery>;

const OPEN = ["open", "in_progress", "ready_for_retest"];
const list = (v: string | undefined, allowed: readonly string[]) => (v ? v.split(",").filter((s) => allowed.includes(s)) : []);

/** The where clause for these filters, inside what the person may see; null when nothing can match. */
export async function findingFilterWhere(user: SessionUser, q: FindingFilters): Promise<Prisma.FindingWhereInput | null> {
  const and: Prisma.FindingWhereInput[] = [await findingScope(user)];
  const sev = list(q.severity, SEVERITIES);
  if (sev.length) and.push({ severity: { in: sev } });
  const status = q.status === "open" ? OPEN : list(q.status, REMEDIATION_STATUSES);
  if (status.length) and.push({ status: { in: status } });
  if (q.state) and.push({ state: { in: q.state.split(",") } });
  if (q.customer) and.push({ engagement: ofCustomer(q.customer) });
  if (q.system) and.push({ systemId: q.system });
  if (q.engagement) and.push({ engagementId: q.engagement });
  if (q.overdue) and.push({ dueAt: { lt: new Date() }, status: { in: OPEN } });
  if (q.released === "1") and.push({ releasedAt: { not: null } });
  if (q.released === "0") and.push({ releasedAt: null });
  if (q.scope === "mine") and.push({ fixAssigneeId: user.id });
  if (q.scope === "owned") and.push(isContact(user) ? fixScope(user) : { releasedAt: { not: null }, system: { owners: { some: { userId: user.id } } } });
  if (q.scope === "accepted") and.push({ status: "risk_accepted" });
  if (q.scope === "retest") {
    if (!can(user, "retests.perform")) return null;
    and.push({ status: "ready_for_retest" });
    if (!can(user, "engagements.view_all")) and.push({ engagement: { members: { some: { userId: user.id, role: { in: ["lead", "tester", "reviewer"] } } } } });
  }
  if (q.q) and.push({ OR: [...(await searchTerms(q.q)).map((v) => ({ title: { contains: v, mode: "insensitive" as const } })), { ticket: { contains: q.q, mode: "insensitive" } }, { affected: { has: q.q } }] });
  return { AND: and };
}
