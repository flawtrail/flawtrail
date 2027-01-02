import { readersOf, requireGiving } from "../../../../utils/inventory/findings";

/** What this finding can tell the inventory about the assets it is linked to, beside what is there now. */
export default defineEventHandler(async (event) => {
  const { user, engagement, giving, assets, fresh } = await requireGiving(event, param(event));
  const systems = new Map((await db.System.where(systemScope(user)).where((s) => s.id.in(assets.flatMap((a) => a.values.filter((v) => v.field === "system").flatMap((v) => [v.value, v.now].filter((x): x is string => typeof x === "string"))))).select("id", "name").all()).map((s) => [s.id, s.name]));
  const text = (field: string, v: unknown): string => (field === "system" ? (systems.get(v as string) ?? "") : Array.isArray(v) ? v.join(", ") : String(v ?? ""));
  return {
    customer: engagement.engagement.customerId ? (await db.Customer.where({ id: engagement.engagement.customerId }).select("name").first())?.name ?? null : null,
    readers: await readersOf(),
    /** Whether it counts at once, or waits for somebody else. */
    atOnce: giving.mode === "auto" || inventoryMay(user).review,
    review: inventoryMay(user).review,
    assets: assets.map(({ asset, values, services, ports }) => ({
      id: asset.id, type: asset.type, key: asset.key, hostname: asset.hostname, name: asset.name,
      values: values.map((v) => ({ field: v.field as "hostname" | "system" | "tags", value: v.value as string | string[], text: text(v.field, v.value), now: text(v.field, v.now) })),
      services: services.map((s) => ({ id: s.id, port: s.port, transport: s.transport, name: s.name, product: s.product, version: s.version })),
      ports,
    })),
    fresh,
  };
});
