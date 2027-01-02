import { OWNER_FIELD, isNothing, readField } from "@flawtrail/core/inventory";
import { correct, decline, finderFor, stampOf, targetOf } from "@flawtrail/db/inventory";
import { z } from "zod";
import { inEngagement, inWords, mayWrite, offered, requireScope } from "../../../../utils/inventory/scope";

const target = z.string().max(600);
const field = z.string().max(60);
const body = z.discriminatedUnion("do", [
  /** It is different for this engagement. null: what came from the inventory counts again. */
  z.object({ do: z.literal("write"), target, field, value: z.unknown() }),
  /** No to what the inventory says now, as they were shown it. */
  z.object({ do: z.literal("decline"), target, fields: z.array(z.object({ field, stamp: z.string().max(64) })).min(1).max(100) }),
  /** The engagement doesn't keep it any more. */
  z.object({ do: z.literal("remove"), target, field }),
]);
const tags = z.array(z.string().trim().min(1).max(60)).max(50);

export default defineEventHandler(async (event) => {
  const id = param(event);
  const s = await requireScope(event, id, "manage");
  const b = await readValid(event, body);
  const { matches, answers, live, kept, fields } = await offered(s, [b.target]);
  if (!s.scope.some((t) => t.inScope && targetOf(t) === b.target)) throw sayError(404, "missing.target");
  const mine = kept.get(b.target) ?? [];
  /** The asset this field was taken from. */
  const from = (field: string) => answers.get(b.target)?.get(mine.find((k) => k.field === field)?.taken?.assetId ?? "");

  if (b.do === "decline") {
    const values = b.fields.flatMap((f) => live.get(from(f.field)?.id ?? "")?.find((l) => l.field === f.field && stampOf(l) === f.stamp) ?? []);
    if (values.length < b.fields.length) throw sayError(409, "inventory.scope.changed");
    await inEngagement(s.engagement, (tx) => decline(tx, { engagementId: id, target: b.target, live: values }));
  } else if (b.do === "remove") {
    await inEngagement(s.engagement, (tx) => tx.InventorySnapshot.where({ engagementId: id, target: b.target, field: b.field, state: "current" }).updateAndCount({ state: "removed" }));
  } else {
    if (!mayWrite(b.field, fields)) throw sayError(400, "inventory.scope.cantWrite");
    let value: unknown = b.value ?? null;
    if (!isNothing(value)) {
      const def = fields.get(b.field);
      if (b.field === "tags") value = [...new Set(tags.parse(value))];
      else if (b.field === "hostname") value = z.string().trim().max(253).parse(value);
      else {
        const read = readField(def ?? fields.get(OWNER_FIELD)!, value, await finderFor(db, s.engagement.customerId));
        if ("error" in read) throw createError({ statusCode: 400, statusMessage: `${read.error}.` });
        value = read.value;
      }
    }
    const text = (await inWords(s.user, [{ field: b.field, value }], fields))(b.field, value);
    const match = matches.get(b.target);
    const asset = [b.field, ...mine.map((k) => k.field)].map(from).find(Boolean) ?? (match && "assets" in match && match.assets.length === 1 ? match.assets[0]! : null);
    await inEngagement(s.engagement, (tx) => correct(tx, { engagementId: id, target: b.target, asset, field: b.field, value, text, byId: s.user.id }));
  }
  await recordActivity(event, { actor: s.user, action: "used_inventory", entityType: "engagement", entityId: id, engagementId: id, metadata: { code: s.engagement.code, title: s.engagement.title, targets: [b.target.replace(/^\S+ /, "")], count: 1, how: b.do, fields: b.do === "decline" ? b.fields.map((f) => f.field) : [b.field] } });
  return { ok: true };
});
