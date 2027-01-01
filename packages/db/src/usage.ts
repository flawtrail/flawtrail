import type { Db } from "./client";
import { backupPlan } from "./backup/queue";
import { disk } from "./files/places";
import { sql } from "./sql";

// What takes up space, for Settings → Status. Files are counted by what the records say about them, and tables by what
// PostgreSQL says about them, with their indexes: nothing here reads a file or goes through a large table.

export const STORAGE_PARTS = ["evidence", "inventory", "backups", "reports", "work", "extras"] as const;
export type StoragePart = (typeof STORAGE_PARTS)[number];

export interface StorageUse {
  parts: {
    key: StoragePart;
    size: number;
    /** What it is made of, the largest first. Empty when there is nothing to tell apart. */
    inside: { key: "pictures" | "copies" | "files" | "assets" | "originals" | "history" | "sources" | "texts" | "audit" | "locked" | "other"; size: number; count?: number }[];
  }[];
  counts: { pictures: number; files: number; assets: number; backups: number | null; reports: number; themes: number; plugins: number };
  /** Where the uploads are. Null when they are in a bucket. */
  disk: { free: number; total: number } | null;
  /** Ways to get some of it back, the one that gives most first. */
  tips: ({ key: "backups"; count: number; size: number; days: number; weeks: number } | { key: "originals" | "history" | "sources"; count: number; size: number })[];
}

/** Less than this isn't worth a tip. */
const WORTH_A_TIP = 100 * 1024 * 1024;
/** An original from before something was blacked out is old by then, for the tip. */
export const OLD_ORIGINAL_DAYS = 90;

const SOURCES = ["InventoryRecord", "InventoryObservation", "InventoryFact", "InventoryExternal", "InventoryRun"];
const HISTORY = ["InventorySignalEvent", "InventoryChange", "InventorySnapshot"];
const EXTRAS = /^(?:Theme|Plugin|ComponentDefinition)/;
/** What the servers need to do their work. */
const OTHER = /^(?:Job|Email|WebhookDelivery|ServiceCheck|Live|UserSession|AgentConnectionToken|OAuth|Counter|RemovedFile|_)/;

export async function storageUse(db: Db): Promise<StorageUse> {
  const [tables, files, originals, [light], [backup], plan, [n], [old], space] = await Promise.all([
    db.rows(
      sql`SELECT c.relname AS name, pg_total_relation_size(c.oid) AS size, greatest(c.reltuples, 0)::bigint AS rows FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace`,
      { name: "text", size: "bigint", rows: "bigint" },
    ),
    // Several uploads of the same file are one file.
    db.rows(
      sql`
      SELECT kind, picture, count(*)::int AS n, sum(size)::bigint AS size FROM (
        SELECT DISTINCT ON (path) CASE WHEN kind = 'image' AND "engagementId" IS NULL THEN 'extra' ELSE kind END AS kind, mime LIKE 'image/%' AS picture, size
        FROM "Asset" ORDER BY path, "engagementId" NULLS LAST
      ) f GROUP BY 1, 2`,
      { kind: "text", picture: "bool", n: "int", size: "bigint" },
    ),
    db.rows(sql`SELECT count(*)::int AS n, coalesce(sum(size), 0)::bigint AS size FROM (SELECT DISTINCT ON (a.path) a.size FROM "Asset" a JOIN "InventoryImage" i ON i."fileId" = a.id AND i."redactedId" IS NOT NULL) f`, { n: "int", size: "bigint" }),
    db.rows(
      sql`SELECT coalesce(sum(size) FILTER (WHERE path LIKE 'inventory/%'), 0)::bigint AS inventory, coalesce(sum(size) FILTER (WHERE path NOT LIKE 'inventory/%'), 0)::bigint AS evidence FROM "LightCopy" WHERE status = 'made'`,
      { inventory: "bigint", evidence: "bigint" },
    ),
    db.rows(sql`SELECT "placeBytes" AS size, kept FROM "Backup" WHERE status = 'done' ORDER BY "finishedAt" DESC LIMIT 1`, { size: "bigint?", kept: "int?" }),
    backupPlan(db),
    db.rows(
      sql`SELECT (SELECT count(*)::int FROM "InventoryAsset" WHERE "mergedIntoId" IS NULL) AS assets, (SELECT count(*)::int FROM "ReportVersion") AS reports, (SELECT count(*)::int FROM "Theme") AS themes, (SELECT count(*)::int FROM "Plugin") AS plugins`,
      { assets: "int", reports: "int", themes: "int", plugins: "int" },
    ),
    db.rows(
      sql`SELECT count(*)::int AS n, coalesce(sum(o.size), 0)::bigint AS size FROM "InventoryImage" i JOIN "Asset" o ON o.id = i."fileId" JOIN "Asset" r ON r.id = i."redactedId" WHERE r."createdAt" < (now() AT TIME ZONE 'UTC') - make_interval(days => ${OLD_ORIGINAL_DAYS}::int)`,
      { n: "int", size: "bigint" },
    ),
    disk(),
  ]);
  const table = (fits: (name: string) => boolean) => tables.filter((t) => fits(t.name)).reduce((sum, t) => sum + Number(t.size), 0);
  const file = (fits: (f: (typeof files)[number]) => boolean) => files.filter(fits).reduce((sum, f) => ({ n: sum.n + f.n, size: sum.size + Number(f.size) }), { n: 0, size: 0 });
  const isInventory = (name: string) => name.startsWith("Inventory");

  const ofFindings = (f: { kind: string }) => f.kind === "evidence" || f.kind === "image";
  const pictures = file((f) => ofFindings(f) && f.picture);
  const others = file((f) => ofFindings(f) && !f.picture);
  const shots = file((f) => f.kind === "inventory");
  const before = { n: originals[0]!.n, size: Number(originals[0]!.size) };
  const history = tables.find((t) => t.name === "InventoryChange");
  const records = tables.find((t) => t.name === "InventoryRecord");
  const inside = {
    evidence: [
      { key: "pictures", size: pictures.size, count: pictures.n },
      { key: "copies", size: Number(light!.evidence) },
      { key: "files", size: others.size, count: others.n },
    ],
    inventory: [
      { key: "assets", size: table((t) => isInventory(t) && !SOURCES.includes(t) && !HISTORY.includes(t)) },
      { key: "pictures", size: shots.size - before.size + Number(light!.inventory), count: shots.n - before.n },
      { key: "originals", size: before.size, count: before.n },
      { key: "history", size: table((t) => HISTORY.includes(t)), count: Number(history?.rows ?? 0) },
      { key: "sources", size: table((t) => SOURCES.includes(t)) + file((f) => f.kind === "scan").size },
    ],
    backups: [{ key: "files", size: Number(backup?.size ?? 0) }],
    reports: [{ key: "files", size: file((f) => f.kind === "pdf" || f.kind === "docx").size }],
    work: [
      { key: "texts", size: table((t) => !isInventory(t) && !EXTRAS.test(t) && !OTHER.test(t) && t !== "ActivityEvent") },
      { key: "audit", size: table((t) => t === "ActivityEvent") },
      { key: "locked", size: file((f) => f.kind === "locked").size },
      { key: "other", size: table((t) => OTHER.test(t)) },
    ],
    extras: [{ key: "files", size: table((t) => EXTRAS.test(t)) + file((f) => ["extra", "font", "logo"].includes(f.kind)).size }],
  } satisfies Record<StoragePart, StorageUse["parts"][number]["inside"]>;

  const keeps = plan?.plan.place?.kind === "folder" ? plan.plan : null;
  const tips: StorageUse["tips"] = [
    // A bucket has rules of its own.
    ...(keeps && backup?.kept && backup.kept > 1 ? [{ key: "backups" as const, count: backup.kept, size: Number(backup.size ?? 0), days: keeps.days, weeks: keeps.weeks }] : []),
    { key: "originals" as const, count: old!.n, size: Number(old!.size) },
    { key: "history" as const, count: Number(history?.rows ?? 0), size: Number(history?.size ?? 0) },
    { key: "sources" as const, count: Number(records?.rows ?? 0), size: Number(records?.size ?? 0) },
  ];
  return {
    parts: STORAGE_PARTS.map((key) => {
      const all: StorageUse["parts"][number]["inside"] = inside[key];
      return { key, size: all.reduce((sum, i) => sum + i.size, 0), inside: all.length > 1 ? all.filter((i) => i.size > 0).sort((a, b) => b.size - a.size) : [] };
    }),
    counts: { pictures: pictures.n, files: others.n, assets: n!.assets, backups: backup ? backup.kept : 0, reports: n!.reports, themes: n!.themes, plugins: n!.plugins },
    disk: space,
    tips: tips.filter((t) => t.size >= WORTH_A_TIP).sort((a, b) => b.size - a.size),
  };
}
