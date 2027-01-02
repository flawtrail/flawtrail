import { readersOf } from "../../../../utils/inventory/findings";
import { givenBack, inWords, requireScope } from "../../../../utils/inventory/scope";

/** What this engagement can tell the inventory: what somebody corrected about its targets, beside what is there now. */
export default defineEventHandler(async (event) => {
  const s = await requireScope(event, param(event), "write");
  const { giving, said } = await givenBack(s);
  const { fields } = await listRules(s.user, s.engagement.customerId);
  const text = await inWords(s.user, said.flatMap((x) => x.values.flatMap((v) => [{ field: v.field, value: v.value }, { field: v.field, value: v.now }])), fields);
  const { review } = inventoryMay(s.user);
  return {
    customer: s.engagement.customerId ? ((await db.Customer.where({ id: s.engagement.customerId }).select("name").first())?.name ?? null) : null,
    readers: await readersOf(),
    atOnce: giving.mode === "auto" || review,
    review,
    targets: said.map(({ target, asset, values }) => ({
      target,
      asset: { id: asset.id, key: asset.key, hostname: asset.hostname },
      values: values.map((v) => ({ field: v.field, label: fields.get(v.field)?.label ?? "", value: v.value, text: text(v.field, v.value), now: text(v.field, v.now) })),
    })),
  };
});
