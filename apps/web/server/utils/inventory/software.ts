import { asksVersion, softwareIs } from "@flawtrail/core/inventory";
import { and, everything, lacks, listsPair, not, nothing, only, or, pairIn, sql, type Where } from "@flawtrail/db";
import type { ListRules } from "../inventory";

// Which software somebody means. PostgreSQL can't tell that 1.9 comes before 1.25, so what there is in an inventory is
// looked up first: many hosts, but few products and versions. They are compared here, and the hosts with those that fit
// are found by them, as they stand there.

interface Software {
  product: string;
  version: string;
}
interface There extends Software {
  /** Not what the service is, but what was found beside it: PHP behind nginx. */
  beside: boolean;
}
/** Of every customer: only going through all their hosts would tell whose it is, and nobody is shown this. */
async function thereIs(): Promise<There[]> {
  const open: Where<"InventoryService"> = (s) => s.state.eq("open");
  const [own, beside] = await Promise.all([
    db.rows(sql`SELECT DISTINCT product, version FROM ${only("InventoryService", open)} WHERE product <> ''`, { product: "text", version: "text" }),
    db.rows(
      sql`SELECT DISTINCT one ->> 'product' AS product, COALESCE(one ->> 'version', '') AS version FROM ${only("InventoryService", (s) => and(open(s), not(lacks(s.data, "software"))))}
        CROSS JOIN LATERAL jsonb_array_elements("InventoryService".data -> 'software') one
        WHERE one ->> 'product' <> '' AND (one ->> 'product', COALESCE(one ->> 'version', '')) IS DISTINCT FROM ("InventoryService".product, "InventoryService".version)`,
      { product: "text", version: "text" },
    ),
  ]);
  return [...own.map((s) => ({ ...s, beside: false })), ...beside.map((s) => ({ ...s, beside: true }))];
}
/** Once for each request, however many filters and counts it has. */
const asked = new WeakMap<ListRules, Promise<There[]>>();

/** The services that a value of the filter means: a part of a name, or versions of a product. */
export async function softwareCalled(said: readonly string[] | undefined, seen: ListRules): Promise<(value: string) => Where<"InventoryService">> {
  if (!said?.some((v) => !/^!?(?:any|none)$/.test(v))) return () => everything;
  if (!asked.has(seen)) asked.set(seen, thereIs());
  const there = await asked.get(seen)!;
  return (value) => {
    const fits = there.filter((s) => softwareIs(value, s));
    const [own, beside] = [false, true].map((b) => fits.filter((s) => s.beside === b).map((s) => [s.product, s.version] as const)) as [[string, string][], [string, string][]];
    if (!fits.length) return nothing;
    return (s) => or(own.length ? pairIn(s.product, s.version, own) : nothing(), beside.length ? listsPair(s.data, "software", ["product", "version"], beside) : nothing());
  };
}

/** The operating systems that a value of that filter means: FortiOS<7.2.6. Without a version it is a part of the name, and the database finds that. */
export async function systemsCalled(customerId: string | null, said: readonly string[]): Promise<(value: string) => string[]> {
  if (!said.some(asksVersion)) return () => [];
  const there = (await db.rows(sql`SELECT DISTINCT os FROM ${only("InventoryAsset", (a) => and(a.customerId.eq(customerId), a.os.neq("")))}`, { os: "text" })).map((r) => r.os);
  return (value) => there.filter((os) => softwareIs(value, { product: os, version: "" }));
}
