import { isAway } from "@flawtrail/core";
import { and } from "@flawtrail/db";
import { toolPlace, type PluginManifest, type PluginTool, type ToolInput } from "@flawtrail/plugin-kit";
import type { EngagementAccess, FindingAccess } from "../access";
import type { SessionUser } from "../auth";
import { inventoryMay } from "../inventory";
import type { ActivePlugin } from "./active";
import { lookupsFor } from "./inventory";

// Which parts of a plugin someone gets to use, and where. The calls a plugin
// makes are checked one by one as well (calls.ts); this decides whether its
// button, panel or screen is there at all.

export interface Place {
  user: SessionUser;
  engagement: EngagementAccess | null;
  finding: FindingAccess | null;
  /** In the inventory, with the plugins that may look it up. */
  asset?: { id: string; name: string; type: string; lookups: string[] };
}

type Action = PluginManifest["actions"][number];
type Audience = "team" | "everyone";

/** People who test, or see everything that is tested. */
export const onTeam = (user: SessionUser) => can(user, "engagements.view_all") || can(user, "findings.write");

/** Where someone is, with their access to it. 404 when they can't open it or it is kept away from plugins. */
export async function openPlace(user: SessionUser, at: { engagementId?: string | null; findingId?: string | null; assetId?: string | null }): Promise<Place> {
  if (at.assetId) {
    const asset = await db.InventoryAsset.where({ id: at.assetId, mergedIntoId: null }).where(inventoryScope(user)).select("id", "key", "type", "customerId").first();
    if (!asset) throw sayError(404, "missing.asset");
    return { user, engagement: null, finding: null, asset: { id: asset.id, name: asset.key, type: asset.type, lookups: await lookupsFor(asset) } };
  }
  if (at.findingId) {
    const row = await db.Finding.where((f) => and(f.id.eq(at.findingId!), f.engagement.some({ pluginsExcluded: false }))).first();
    const finding = row && (await findingAccessFor(user, row));
    if (!finding) {
      const away = row ? null : await lockedFindingFor(user, at.findingId);
      if (away && !away.pluginsExcluded) lockedAway(away);
      notFound("That finding");
    }
    return { user, finding, engagement: finding.engagement };
  }
  if (at.engagementId) {
    const row = await db.Engagement.first({ id: at.engagementId, pluginsExcluded: false });
    const engagement = row && (await engagementAccessFor(user, row));
    if (!engagement) notFound("That engagement");
    if (isAway(engagement.engagement.lock)) lockedAway(engagement.engagement);
    return { user, engagement, finding: null };
  }
  return { user, engagement: null, finding: null };
}

const seesAll = (p: Place) => (p.finding ? p.finding.view === "full" : p.engagement ? p.engagement.view === "full" : onTeam(p.user));

export const isFor = (audience: Audience, p: Place) => audience === "everyone" || seesAll(p);

export function mayAct(a: Pick<Action, "who">, p: Place): boolean {
  // Every lookup says something about a customer to somebody else, and can cost money.
  if (p.asset) return inventoryMay(p.user).edit;
  if (a.who === "view") return true;
  const writes = p.finding ? p.finding.canEdit : p.engagement ? p.engagement.canWrite : can(p.user, "findings.write");
  if (a.who === "edit") return writes;
  return p.finding ? p.finding.canRemediate : can(p.user, "remediation.manage");
}

/** Whether a button can be pressed here. One that names no place is only offered by the plugin's own panels and widgets. */
export function isAt(m: PluginManifest, a: Action, p: Place): boolean {
  if (p.asset) return a.places.includes("asset") && p.asset.lookups.includes(m.id) && (!a.assets || a.assets.some((type) => type === p.asset!.type));
  const at = placeName(p);
  if (a.places.length) return a.places.includes(at ?? "palette");
  return (at ? m.panels.filter((x) => x.place === at) : m.widgets).some((x) => isFor(x.audience, p));
}

export const placeName = (p: Place) => (p.finding ? ("finding" as const) : p.engagement ? ("engagement" as const) : null);

/** A plugin that only reads released findings has nothing to say about a draft. */
export const canRead = (plugin: ActivePlugin, p: Place) => !p.finding || !!p.finding.finding.releasedAt || plugin.package.manifest.permissions.includes("read:drafts");

export const placeInput = (p: Place) => ({ engagementId: p.engagement?.engagement.id ?? null, findingId: p.finding?.finding.id ?? null, assetId: p.asset?.id ?? null });

// ── Tools of agents ──

/** The finding or engagement the input names, as far as this person or agent can open it. 404 when they can't. */
export async function placeOfTool(user: SessionUser, plugin: ActivePlugin, tool: PluginTool, input: ToolInput): Promise<Place> {
  const at = toolPlace(tool, input);
  const place = await openPlace(user, at);
  if (at.findingId && at.engagementId && at.engagementId !== place.engagement?.engagement.id) throw createError({ statusCode: 400, statusMessage: "That finding is in another engagement." });
  if (placeName(place) && (place.finding ?? place.engagement)!.view !== "full" && user.kind === "agent") notFound(at.findingId ? "That finding" : "That engagement");
  if (!canRead(plugin, place)) throw createError({ statusCode: 409, statusMessage: `${plugin.package.manifest.name} only works with released findings.` });
  return place;
}

type ToolAction = "used_plugin" | "asked_plugin" | "refused_plugin" | "cancelled_plugin";
type Subject = { engagementId: string | null; finding: Pick<FindingAccess["finding"], "id" | "number" | "title" | "systemId"> | null };
/** How the audit log tells of it. Never what was filled in. */
export function aboutTool(action: ToolAction, plugin: ActivePlugin, tool: PluginTool, place: Place, more: Record<string, string> = {}) {
  return aboutRequest(action, { plugin: plugin.id, name: plugin.package.manifest.name, used: tool.title }, { engagementId: place.engagement?.engagement.id ?? null, finding: place.finding?.finding ?? null }, more);
}
/** The same, also when nobody opened the place, or the plugin is gone. */
export function aboutRequest(action: ToolAction, tool: { plugin: string; name: string; used: string }, { engagementId, finding: f }: Subject, more: Record<string, string> = {}) {
  return {
    action,
    entityType: f ? ("finding" as const) : engagementId ? ("engagement" as const) : ("plugin" as const),
    entityId: f?.id ?? engagementId ?? tool.plugin,
    engagementId,
    findingId: f?.id,
    systemId: f?.systemId,
    metadata: { ...tool, ...(f && { number: f.number, title: f.title }), ...more },
  };
}
