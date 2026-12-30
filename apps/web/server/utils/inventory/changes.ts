import type { Row } from "@flawtrail/db";
import type { SessionUser } from "../auth";
import { sourceNames } from "./list";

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
  const who = values.flatMap((v) => (Array.isArray(v) ? v : [])).filter((v): v is Record<string, string> => !!v && typeof v === "object");
  const systemIds = rows.filter((r) => r.what === "system").flatMap((r) => [r.before, r.after]).filter((v): v is string => typeof v === "string");
  const [sources, people, groups, systems, fields] = await Promise.all([
    sourceNames(user),
    db.User.where((u) => u.id.in([...new Set([...rows.flatMap((r) => (r.byId ? [r.byId] : [])), ...who.flatMap((w) => (w.user ? [w.user] : []))])])).select("id", "name").all(),
    db.Group.where((g) => g.id.in([...new Set(who.flatMap((w) => (w.group ? [w.group] : [])))])).select("id", "name").all(),
    db.System.where((s) => s.id.in([...new Set(systemIds)])).where(systemScope(user)).select("id", "name").all(),
    db.FieldDefinition.where({ entity: "asset" }).select("key", "label").all(),
  ]);
  const name = (rows: { id: string; name: string }[], id: string) => rows.find((r) => r.id === id)?.name ?? "";
  const words = (r: Row<"InventoryChange">, v: unknown): unknown => {
    if (r.what === "system") return typeof v === "string" ? name(systems, v) : "";
    if (!Array.isArray(v)) return v;
    return v.map((x) => (x && typeof x === "object" ? (x.user ? name(people, x.user) : x.group ? name(groups, x.group) : (x.name ?? "")) : String(x))).filter(Boolean);
  };
  return rows.map((r) => ({
    id: r.id, kind: r.kind, what: r.what, label: fields.find((f) => f.key === r.what)?.label ?? "",
    before: words(r, r.before), after: words(r, r.after),
    source: sources.get(r.sourceId ?? "") ?? null, by: people.find((p) => p.id === r.byId) ?? null,
    observedAt: r.observedAt.toISOString(), at: r.at.toISOString(),
  }));
}
