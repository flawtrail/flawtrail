import { REMEDIATION_STATUSES, SEVERITIES } from "@flawtrail/core";
import { allOf, and, type Where, contains, has, or } from "@flawtrail/db";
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
  /** mine: I was asked to fix it, myself or in a group · owned: on systems I look after · retest: waiting for a retest I can do · accepted: risk accepted */
  scope: z.enum(["all", "mine", "owned", "retest", "accepted"]).default("all"),
  overdue: z.enum(["1"]).optional(),
  released: z.enum(["0", "1"]).optional(),
  q: z.string().trim().max(200).optional(),
});
export type FindingFilters = z.infer<typeof findingFilterQuery>;

const OPEN = ["open", "in_progress", "ready_for_retest"];
const list = (v: string | undefined, allowed: readonly string[]) => (v ? v.split(",").filter((s) => allowed.includes(s)) : []);

/** The where clause for these filters, inside what the person may see; null when nothing can match. */
export async function findingFilterWhere(user: SessionUser, q: FindingFilters): Promise<Where<"Finding"> | null> {
  const rules: Where<"Finding">[] = [await findingScope(user)];
  const sev = list(q.severity, SEVERITIES);
  if (sev.length) rules.push((f) => f.severity.in(sev));
  const status = q.status === "open" ? OPEN : list(q.status, REMEDIATION_STATUSES);
  if (status.length) rules.push((f) => f.status.in(status));
  if (q.state) rules.push((f) => f.state.in(q.state!.split(",")));
  if (q.customer) rules.push((f) => f.engagement.some(ofCustomer(q.customer!)));
  if (q.system) rules.push((f) => f.systemId.eq(q.system!));
  if (q.engagement) rules.push((f) => f.engagementId.eq(q.engagement!));
  if (q.overdue) rules.push((f) => and(f.dueAt.lt(new Date()), f.status.in(OPEN)));
  if (q.released === "1") rules.push((f) => f.releasedAt.isNotNull());
  if (q.released === "0") rules.push((f) => f.releasedAt.isNull());
  if (q.scope === "mine") rules.push(givenTo(user.id));
  if (q.scope === "owned") rules.push(isContact(user) ? fixScope(user) : (f) => and(f.releasedAt.isNotNull(), f.system.some(lookedAfterBy(user.id))));
  if (q.scope === "accepted") rules.push((f) => f.status.eq("risk_accepted"));
  if (q.scope === "retest") {
    if (!can(user, "retests.perform")) return null;
    rules.push((f) => f.status.eq("ready_for_retest"));
    if (!can(user, "engagements.view_all")) rules.push((f) => f.engagement.some((e) => e.members.some((en) => and(en.userId.eq(user.id), en.role.in(["lead", "tester", "reviewer"])))));
  }
  if (q.q) {
    const typed = q.q;
    const terms = await searchTerms(typed);
    rules.push((f) => or(...terms.map((t) => contains(f.title, t)), contains(f.ticket, typed), has(f.affected, typed)));
  }
  return allOf(...rules);
}
