import type { Who } from "@flawtrail/core/inventory";
import type { Row } from "@flawtrail/db";
import type { SessionUser } from "../auth";
import { sourceNames } from "./list";
import { whoIn } from "./who";

/** One line of history, with names in place of ids. */
export interface ChangeOnPage {
  id: string;
  kind: string;
  what: string;
  /** What the organisation calls the field. Empty for the ones that come with Flawtrail. */
  label: string;
  before: unknown;
  after: unknown;
  source: { id: string; name: string; kind: string } | null;
  by: { id: string; name: string } | null;
  observedAt: string;
  at: string;
}

export async function changesOnPage(user: SessionUser, rows: Row<"InventoryChange">[]): Promise<ChangeOnPage[]> {
  const values = rows.flatMap((r) => [r.before, r.after]);
  const systemIds = rows.filter((r) => r.what === "system").flatMap((r) => [r.before, r.after]).filter((v): v is string => typeof v === "string");
  const [sources, people, who, systems, fields] = await Promise.all([
    sourceNames(user),
    db.User.where((u) => u.id.in([...new Set(rows.flatMap((r) => (r.byId ? [r.byId] : [])))])).select("id", "name").all(),
    whoIn(values),
    db.System.where((s) => s.id.in([...new Set(systemIds)])).where(systemScope(user)).select("id", "name").all(),
    db.FieldDefinition.where({ entity: "asset" }).select("key", "label").all(),
  ]);
  const words = (r: Row<"InventoryChange">, v: unknown): unknown => {
    if (r.what === "system") return typeof v === "string" ? (systems.find((s) => s.id === v)?.name ?? "") : "";
    if (!Array.isArray(v)) return v;
    return v.map((x) => (x && typeof x === "object" ? who(x as Who).name : String(x))).filter(Boolean);
  };
  const sourceOf = (id: string | null) => { const s = sources.get(id ?? ""); return s ? { id: s.id, name: s.name, kind: s.kind } : null; };
  return rows.map((r) => ({
    id: r.id, kind: r.kind, what: r.what, label: fields.find((f) => f.key === r.what)?.label ?? "",
    before: words(r, r.before), after: words(r, r.after),
    source: sourceOf(r.sourceId), by: people.find((p) => p.id === r.byId) ?? null,
    observedAt: r.observedAt.toISOString(), at: r.at.toISOString(),
  }));
}
