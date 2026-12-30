import { createHash } from "node:crypto";
import {
  ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD, appliesTo, canonical, isNothing, isWho, parseIp, parseNetwork, placesIn, providerName, sameValue,
  type AssetField, type AssetType, type Exposure, type Who,
} from "@flawtrail/core/inventory";
import { targetKey } from "@flawtrail/plugin-kit/scope";
import { and, or } from "@prisma/orm-postgres/orm-client";
import type { Db, Row } from "../client";
import { count, json, type Where } from "../query";
import { grouped, type Winner } from "./settle";

// What the inventory knows about the targets in an engagement's scope. The scope decides what is tested: this only looks for
// what is in it already, and never adds to it. What somebody approves is kept in the engagement as it was then, apart from
// the target's own notes. When the inventory says something else later, somebody is asked again.

type Asset = Row<"InventoryAsset">;
export type Snapshot = Row<"InventorySnapshot">;
export interface ScopeTarget {
  kind: string;
  value: string;
  inScope: boolean;
}

/** The same target, however often the scope is saved and in whatever order. Another address is another target. */
export const targetOf = (t: Pick<ScopeTarget, "kind" | "value">): string => `${t.kind} ${targetKey(t.value)}`.slice(0, 600);

/** What there is to take over, in the order of the page. Then come the inventory's other fields. */
export const ENRICHES = ["system", OWNER_FIELD, TEAM_FIELD, ENVIRONMENT_FIELD, "exposure", "tags", "hostname", "services", "os", "provider"] as const;
/** Ticked when somebody opens it: whose it is and where it belongs. The rest is there to choose. */
export const USUALLY_TAKEN: readonly string[] = ["system", OWNER_FIELD, TEAM_FIELD, ENVIRONMENT_FIELD, "exposure", "tags"];
/** What an engagement can correct for itself. The others were seen, and aren't a matter of opinion. */
export const CORRECTED: readonly string[] = [OWNER_FIELD, TEAM_FIELD, ENVIRONMENT_FIELD, "tags"];
/** A network says these about itself, and nothing about what is on it. */
const OF_NETWORK: readonly string[] = ["system", OWNER_FIELD, TEAM_FIELD, ENVIRONMENT_FIELD, "tags"];

// ── Finding them ──

export type Match =
  | { is: "one"; assets: [Asset] }
  /** The same address on several networks, or a name that several hosts have: somebody chooses. */
  | { is: "several"; assets: Asset[] }
  /** Many addresses. Says what is known of them, and offers only what the network says about itself. */
  | { is: "range"; assets: Asset[]; inside: { assets: number; exposed: number } }
  | { is: "excluded" }
  /** Not an address or a name that one asset could have. */
  | { is: "none"; why: "unknown" | "wildcard" | "other" };

/** One name without a dot, such as portal-01: how a host is called where it is. */
const HOSTNAME = /^[a-z0-9](?:[a-z0-9_-]{0,61}[a-z0-9])?$/i;
const isWild = (v: string) => /(^|[/.])\*\./.test(v) || v.trim().startsWith("*");
/** The whole of somewhere, and not a page of it. */
const isWhole = (v: string) => !/[/?#]./.test(targetKey(v)) || !!parseNetwork(v.trim());

function excluder(out: readonly ScopeTarget[]) {
  const keys = new Set(out.map((t) => targetKey(t.value)));
  const whole = out.filter((t) => isWhole(t.value));
  const nets = whole.flatMap((t) => parseNetwork(t.value.trim()) ?? []);
  const names = new Set(whole.flatMap((t) => placesIn(t.value).filter((p) => p.port === null || /^https?:/i.test(t.value)).map((p) => p.key)));
  const wild = whole.filter((t) => isWild(t.value)).map((t) => targetKey(t.value).replace(/^\*/, ""));
  return (t: ScopeTarget, key: string | undefined) => {
    if (keys.has(targetKey(t.value))) return true;
    if (!key) return false;
    const ip = parseIp(key);
    return names.has(key) || (ip ? nets.some((n) => n.first <= ip.key && ip.key <= n.last) : wild.some((w) => key.endsWith(w)));
  };
}

/** The assets of this customer that these targets are, among those that `may` lets somebody see. Only exact addresses and names. */
export async function matchTargets(db: Db, { customerId, may, scope, targets }: { customerId: string | null; may: Where<"InventoryAsset">; scope: readonly ScopeTarget[]; targets: readonly ScopeTarget[] }): Promise<Map<string, Match>> {
  const isOut = excluder(scope.filter((t) => !t.inScope));
  const read = targets.filter((t) => t.inScope).map((t) => ({ t, id: targetOf(t), net: parseNetwork(t.value.trim()), key: isWild(t.value) ? undefined : t.kind === "host" && HOSTNAME.test(t.value.trim()) ? t.value.trim().toLowerCase() : placesIn(t.value).find((p) => p.kind !== "network")?.key }));
  const keys = [...new Set(read.flatMap((r) => [r.key ?? [], r.net?.text ?? []].flat()))];
  const mine = db.InventoryAsset.where({ customerId }).where(may).where((a) => a.state.neq("archived"));
  // Some write the hostname as PORTAL-01.
  const spelled = [...new Set(keys.flatMap((k) => [k, k.toUpperCase()]))];
  const found = keys.length ? await mine.where((a) => or(a.key.in(keys), a.hostname.in(spelled))).orderBy((a) => a.id.asc()).all() : [];
  // One that was merged lives on in another.
  const kept = new Map<string, Asset>();
  for (const a of found) {
    let is: Asset | null = a;
    for (let i = 0; is?.mergedIntoId && i < 10; i++) is = await mine.where({ id: is.mergedIntoId }).first();
    if (is && !is.mergedIntoId) kept.set(a.id, is);
  }
  const one = (list: Asset[]) => [...new Map(list.flatMap((a) => kept.get(a.id) ?? []).map((a) => [a.id, a])).values()];

  const out = new Map<string, Match>();
  for (const { t, id, net, key } of read) {
    if (out.has(id)) continue;
    if (isOut(t, key ?? net?.text)) out.set(id, { is: "excluded" });
    else if (net && net.first !== net.last) {
      const within: Where<"InventoryAsset"> = (a) => and(a.type.neq("network"), a.mergedIntoId.isNull(), a.ipKey.gte(net.first), a.ipLast.lte(net.last));
      const [all, exposed] = await Promise.all([count(mine.where(within)), count(mine.where(within).where({ exposure: "exposed" }))]);
      out.set(id, { is: "range", assets: one(found.filter((a) => a.key === net.text)), inside: { assets: all, exposed } });
    } else if (!key) out.set(id, { is: "none", why: isWild(t.value) ? "wildcard" : "other" });
    else {
      const exact = one(found.filter((a) => a.key === key));
      const hosts = exact.length ? exact : one(found.filter((a) => a.hostname.toLowerCase() === key));
      out.set(id, hosts.length > 1 ? { is: "several", assets: hosts } : hosts.length ? { is: "one", assets: [hosts[0]!] } : { is: "none", why: "unknown" });
    }
  }
  return out;
}

// ── What it says now ──

export interface Live {
  field: string;
  value: unknown;
  /** How it reads. An exposure is its level, which the page has words for. */
  text: string;
  source: string;
  observedAt: Date;
}

/** What counts now for each of these assets, of what `fields` lets somebody see. Nothing for what nobody knows. */
export async function liveOf(db: Db, assets: readonly Asset[], fields: ReadonlyMap<string, AssetField>): Promise<Map<string, Live[]>> {
  const ids = assets.map((a) => a.id);
  if (!ids.length) return new Map();
  const [contacts, services, sources, systems, exposures] = await Promise.all([
    db.InventoryContact.where((c) => c.assetId.in(ids)).orderBy((c) => c.order.asc()).include("user", (u) => u.select("id", "name")).include("group", (g) => g.select("id", "name")).all(),
    db.InventoryService.where((s) => and(s.assetId.in(ids), s.state.eq("open"))).orderBy([(s) => s.port.asc(), (s) => s.transport.asc()]).select("assetId", "port", "transport", "name", "product", "version", "lastSeenAt").all(),
    db.InventorySource.select("id", "name").all(),
    db.System.where((s) => s.id.in(assets.flatMap((a) => a.systemId ?? []))).select("id", "name").all(),
    db.InventoryExposure.where((e) => e.assetId.in(ids)).orderBy((e) => e.observedAt.desc()).select("assetId", "level", "sourceId", "observedAt").all(),
  ]);
  const named = new Map(sources.map((s) => [s.id, s.name]));
  const contactsOf = grouped(contacts, (c) => c.assetId);
  const servicesOf = grouped(services, (s) => s.assetId);

  return new Map(assets.map((a): [string, Live[]] => {
    const winners = (a.winners ?? {}) as object as Record<string, Winner | undefined>;
    const seen = a.lastSeenAt ?? a.updatedAt;
    const out: Live[] = [];
    const say = (field: string, value: unknown, text: string, from?: { source: string; observedAt: Date }) => {
      if (isNothing(value) || (a.type === "network" && !OF_NETWORK.includes(field) && !fields.has(field))) return;
      const w = winners[field];
      out.push({ field, value, text, source: from?.source ?? named.get(w?.source ?? "") ?? "", observedAt: from?.observedAt ?? (w ? new Date(w.at) : seen) });
    };
    const who = (field: string) => (contactsOf.get(a.id) ?? []).filter((c) => c.field === field);
    const people = (field: string) => {
      const those = who(field);
      say(field, those.map((c): Who => (c.user ? { user: c.user.id } : c.group ? { group: c.group.id } : { name: c.name })), those.map((c) => c.user?.name ?? c.group?.name ?? c.name).join(", "));
    };
    const about = (field: string) => fields.has(field) && appliesTo(fields.get(field)!, a.type as AssetType);

    if (a.systemId) say("system", a.systemId, systems.find((s) => s.id === a.systemId)?.name ?? "");
    for (const f of [OWNER_FIELD, TEAM_FIELD]) if (about(f)) people(f);
    if (about(ENVIRONMENT_FIELD)) say(ENVIRONMENT_FIELD, a.environment, a.environment);
    const level = a.exposure as Exposure;
    const seenAs = exposures.find((e) => e.assetId === a.id && e.level === level);
    if (level !== "unknown") say("exposure", level, level, seenAs && { source: named.get(seenAs.sourceId) ?? "", observedAt: seenAs.observedAt });
    const tags = [...new Set([...a.tags, ...a.inheritedTags])].sort((x, y) => x.localeCompare(y));
    say("tags", tags, tags.join(", "));
    if (a.key !== a.hostname) say("hostname", a.hostname, a.hostname);
    const open = (servicesOf.get(a.id) ?? []).map((s) => ({ text: [`${s.port}/${s.transport}`, [s.product, s.version].filter(Boolean).join(" ") || s.name].filter(Boolean).join(" "), at: s.lastSeenAt }));
    say("services", open.map((s) => s.text).slice(0, 100), open.map((s) => s.text).slice(0, 100).join(", "), { source: "", observedAt: open.reduce((t, s) => (s.at && s.at > t ? s.at : t), new Date(0)) });
    say("os", a.os, a.os);
    if (a.provider) say("provider", [a.provider, a.region].filter(Boolean).join(" "), [providerName(a.provider), a.region].filter(Boolean).join(" "));
    for (const f of fields.values()) {
      if ([OWNER_FIELD, TEAM_FIELD, ENVIRONMENT_FIELD].includes(f.key) || !about(f.key)) continue;
      if (isWho(f.type)) people(f.key);
      else {
        const v = (a.fields as Record<string, unknown>)[f.key];
        say(f.key, v, Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v ?? ""));
      }
    }
    return [a.id, out];
  }));
}

// ── What the engagement has ──

export interface Kept {
  field: string;
  /** What was approved from the inventory, and what somebody wrote here instead. */
  taken: Snapshot | null;
  written: Snapshot | null;
}
/** What stands in the engagement about its targets, by target. */
export async function keptIn(db: Db, engagementId: string): Promise<Map<string, Kept[]>> {
  const rows = await db.InventorySnapshot.where({ engagementId, state: "current" }).orderBy((s) => s.approvedAt.asc()).all();
  return new Map([...grouped(rows, (r) => r.target)].map(([target, those]) => [
    target,
    [...grouped(those, (r) => r.field)].map(([field, both]) => ({ field, taken: both.findLast((r) => r.kind === "taken") ?? null, written: both.findLast((r) => r.kind === "written") ?? null })),
  ]));
}

/** The inventory says something else than what was approved, and nobody said no to exactly that. */
export function isNews(kept: Kept, live: Live | undefined): live is Live {
  if (!kept.taken || !live || sameValue(live.value, kept.taken.value)) return false;
  return !sameValue(live.value, kept.taken.declined) && !(kept.written && sameValue(live.value, kept.written.value));
}

/** The stamp of what somebody was shown, so that they approve that and nothing else. */
export const stampOf = (l: Pick<Live, "value">): string => createHash("sha256").update(canonical(l.value)).digest("base64url").slice(0, 22);

/** Keeps what was approved for a target, as it is now. What a person wrote there goes, because they chose this instead. */
export async function approve(tx: Db, k: { engagementId: string; target: string; asset: Asset; live: readonly Live[]; byId: string }): Promise<void> {
  if (!k.live.length) return;
  await tx.InventorySnapshot.where({ engagementId: k.engagementId, target: k.target, state: "current" }).where((s) => s.field.in(k.live.map((l) => l.field))).updateAndCount({ state: "replaced" });
  for (const l of k.live) {
    await tx.InventorySnapshot.create({ engagementId: k.engagementId, target: k.target, assetId: k.asset.id, assetName: k.asset.key, revision: k.asset.revision, field: l.field, value: json(l.value as object), text: l.text.slice(0, 2000), sourceName: l.source, observedAt: l.observedAt, approvedById: k.byId });
  }
}

/** Somebody writes it as it is for this engagement. null: what was taken from the inventory counts again. */
export async function correct(tx: Db, k: { engagementId: string; target: string; asset: Pick<Asset, "id" | "key" | "revision"> | null; field: string; value: unknown; text: string; byId: string }): Promise<void> {
  await tx.InventorySnapshot.where({ engagementId: k.engagementId, target: k.target, field: k.field, kind: "written", state: "current" }).updateAndCount({ state: "replaced" });
  if (isNothing(k.value)) return;
  await tx.InventorySnapshot.create({ engagementId: k.engagementId, target: k.target, assetId: k.asset?.id ?? null, assetName: k.asset?.key ?? "", revision: k.asset?.revision ?? 0, field: k.field, value: json(k.value as object), text: k.text.slice(0, 2000), observedAt: new Date(), kind: "written", approvedById: k.byId });
}

/** No to what the inventory says now. It is asked again when it says something else. */
export async function decline(tx: Db, k: { engagementId: string; target: string; live: readonly Live[] }): Promise<void> {
  for (const l of k.live) await tx.InventorySnapshot.where({ engagementId: k.engagementId, target: k.target, field: l.field, kind: "taken", state: "current" }).updateAndCount({ declined: json(l.value as object) });
}
