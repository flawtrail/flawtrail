import { and } from "@flawtrail/db";
import { decideAll, type Outcome } from "@flawtrail/db/inventory";
import { z } from "zod";
import { reviewable } from "../../../utils/inventory/review";

const id = z.string().min(1).max(64);
const body = z.object({
  customer: z.string().min(1).max(64),
  /** `mark`: how it stood when they looked at it. An answer to something that changed since is refused. */
  items: z.array(z.object({ id, mark: z.string().min(1).max(64) })).min(1).max(200),
  decision: z.discriminatedUnion("do", [
    z.object({ do: z.enum(["accept", "keep", "dismiss"]) }),
    z.object({ do: z.literal("correct"), value: z.json().refine((v) => JSON.stringify(v).length <= 20_000) }),
    z.object({ do: z.literal("match"), people: z.array(z.object({ name: z.string().min(1).max(200), user: id.optional(), group: id.optional() })).min(1).max(50), remember: z.boolean().default(false) }),
    z.object({ do: z.literal("network"), spaceId: id }),
    z.object({ do: z.literal("asset"), assetId: id }),
  ]),
});

/** Answers what waits for a decision. Each on its own: one that changed meanwhile doesn't stop the others. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "review");
  const b = await readValid(event, body);
  const customerId = await requireInventoryOf(user, b.customer);
  // Somebody else can have answered it while it was on the page. That is said.
  const scope = await reviewable(user, customerId, true);
  const { decision } = b;
  // Only one that they can see can be the one that it is.
  if (decision.do === "asset" && !(await db.InventoryAsset.where({ id: decision.assetId, customerId }).where(inventoryScope(user)).select("id").first())) throw sayError(404, "missing.asset");
  const theirs = new Map((await db.InventoryProposal.where((p) => and(p.id.in(b.items.map((i) => i.id)), scope(p))).select("id", "what", "sourceId").all()).map((p) => [p.id, p]));
  const done = await decideAll(db, b.items.filter((i) => theirs.has(i.id)), decision, { byId: user.id });
  // Who somebody is, is the same wherever this source says so.
  if (decision.do === "match" && decision.remember && done.some((o) => "state" in o)) done.push(...(await alsoAsked(scope, [...theirs.values()].map((p) => p.sourceId), decision, user.id)));
  const outcomes: Outcome[] = [...done, ...b.items.filter((i) => !theirs.has(i.id)).map((i): Outcome => ({ id: i.id, error: "gone", message: "" }))];

  const answered = outcomes.flatMap((o) => ("state" in o && o.state !== "outdated" ? [o] : []));
  if (answered.length) {
    const about = [...new Set(answered.flatMap((o) => (o.assetId ? [o.assetId] : [])))];
    const names = await db.InventoryAsset.where((a) => a.id.in(about.slice(0, 50))).select("key").all();
    await recordActivity(event, {
      actor: user, action: "reviewed_assets", entityType: "inventory", entityId: about.length === 1 ? about[0]! : null,
      metadata: { decision: answered[0]!.state, count: answered.length, assets: names.length ? names.map((a) => a.key) : [...new Set(answered.flatMap((o) => theirs.get(o.id)?.what ?? []))].slice(0, 50), ...(decision.do === "match" && decision.remember && { remembered: decision.people.map((p) => p.name) }) },
    });
  }
  return { outcomes };
});

/** The other questions of the same source that are about the same names. */
async function alsoAsked(scope: Awaited<ReturnType<typeof reviewable>>, sourceIds: string[], decision: Extract<z.output<typeof body>["decision"], { do: "match" }>, byId: string): Promise<Outcome[]> {
  const names = new Set(decision.people.map((p) => p.name));
  const rows = await db.InventoryProposal.where((p) => and(scope(p), p.state.eq("open"), p.reason.eq("person_unknown"), p.sourceId.in(sourceIds))).select("id", "suggested").limit(2000).all();
  const same = rows.filter((r) => Array.isArray(r.suggested) && r.suggested.some((w) => !!w && typeof w === "object" && names.has(String((w as { name?: string }).name ?? ""))));
  return decideAll(db, same.map((r) => ({ id: r.id })), { ...decision, remember: false }, { byId });
}
