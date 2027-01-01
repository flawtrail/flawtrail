import { and, or, type Row, type Where } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import type { SessionUser } from "./auth";
import { activePlugin } from "./plugins/active";
import { onTeam, openPlace } from "./plugins/place";

// A screen can only use collections declared by its own installed plugin.
export async function documentUser(event: H3Event, write = false) {
  const user = await requireUser(event);
  const pluginId = param(event), collection = param(event, "collection");
  const plugin = await activePlugin(pluginId);
  const manifest = plugin?.package.manifest;
  const config = manifest?.collections?.find(c => c.id === collection);
  if (!manifest || !config || user.outside || user.kind !== "human" || user.tokenId || !onTeam(user) || !manifest.permissions.includes("read:documents")) throw sayError(404, "documents.missing");
  const writable = manifest.permissions.includes("write:documents");
  if (write && !writable) throw sayError(403, "documents.readOnly");
  setHeader(event, "Cache-Control", "private, no-store");
  return { user, pluginId, config, manifest, writable };
}
type CollectionAccess = Awaited<ReturnType<typeof documentUser>>;

export const documentOwner = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("customer"), id: z.string().min(1).max(64) }),
  z.object({ kind: z.literal("engagement"), id: z.string().min(1).max(64) }),
  z.object({ kind: z.literal("finding"), id: z.string().min(1).max(64) }),
]);
export const documentTitle = z.string().trim().min(1).max(120);
export type DocumentOwner = z.infer<typeof documentOwner>;
export function documentScope(row: Pick<Row<"PluginDocument">, "customerId" | "findingId" | "engagementId">): DocumentOwner {
  if (row.findingId) return { kind: "finding", id: row.findingId };
  if (row.engagementId) return { kind: "engagement", id: row.engagementId };
  return { kind: "customer", id: row.customerId! };
}

export const documentEngagements = (user: SessionUser): Where<"Engagement"> =>
  (e) => and(fullScope(user)(e), e.pluginsExcluded.eq(false), e.lock.eq(""));
export const documentCustomers = (user: SessionUser): Where<"Customer"> =>
  (c) => user.vendorId ? c.id.in([]) : customerScope(user)(c);
export const visibleDocuments = ({ user, config, manifest, pluginId }: CollectionAccess): Where<"PluginDocument"> => {
  const engagements = documentEngagements(user);
  return d => and(d.pluginId.eq(pluginId), d.collection.eq(config.id), or(
    config.owners.includes("customer") ? d.customer.some(documentCustomers(user)) : d.id.in([]),
    config.owners.includes("engagement") ? d.engagement.some(engagements) : d.id.in([]),
    config.owners.includes("finding") ? d.finding.some(f => and(f.engagement.some(engagements), manifest.permissions.includes("read:drafts") ? f.id.isNotNull() : f.releasedAt.isNotNull())) : d.id.in([]),
  ));
};

export async function documentAccess(ctx: CollectionAccess, owner: DocumentOwner, write = false) {
  const { manifest, config, user } = ctx;
  if (!config.owners.includes(owner.kind)) throw sayError(404, "documents.missing");
  let customerId: string | null;
  let engagementId: string | null = null;
  let writable = false;
  let label: string;
  if (owner.kind === "customer") {
    const c = await db.Customer.where(documentCustomers(user)).first({ id: owner.id });
    if (!c) throw sayError(404, "documents.missing");
    customerId = c.id;
    writable = !c.archived && can(user, "findings.write");
    label = c.name;
  } else {
    const { engagement, finding } = await openPlace(user, owner.kind === "finding" ? { findingId: owner.id } : { engagementId: owner.id });
    if (!engagement || engagement.view !== "full" || engagement.engagement.lock || (finding && (finding.view !== "full" || (!finding.finding.releasedAt && !manifest.permissions.includes("read:drafts"))))) throw sayError(404, "documents.missing");
    customerId = engagement.engagement.customerId;
    engagementId = engagement.engagement.id;
    writable = finding ? finding.canEdit : engagement.canWrite;
    label = finding ? finding.finding.title : engagement.engagement.title;
  }
  writable = writable && ctx.writable;
  if (write && !writable) throw sayError(403, "documents.readOnly");
  return { customerId, engagementId, writable, label, owner };
}

export async function openDocument(event: H3Event, write = false) {
  const ctx = await documentUser(event, write);
  const id = param(event, "document");
  const row = await db.PluginDocument.where(visibleDocuments(ctx)).select("id", "customerId", "engagementId", "findingId", "title", "revision", "updatedAt", "author").first({ id });
  if (!row) throw sayError(404, "documents.missing");
  const access = await documentAccess(ctx, documentScope(row), write);
  return { ...ctx, row, access };
}

export function documentActivity(event: H3Event, { user, pluginId, manifest, config }: CollectionAccess, access: Awaited<ReturnType<typeof documentAccess>>, id: string, operation: string) {
  return recordActivity(event, {
    actor: user, entityType: "plugin", entityId: pluginId, action: "used_plugin",
    engagementId: access.engagementId, findingId: access.owner.kind === "finding" ? access.owner.id : null,
    metadata: { name: manifest.name, collection: config.id, operation, documentId: id, scope: access.owner.kind },
  });
}

const raster = z.string().max(180000).regex(/^data:image\/(?:png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+=*$/);
export const documentPreview = z.union([z.literal(""), raster]);
export const documentConflict = () => sayError(409, "documents.conflict");
export const documentContent = z.record(z.string(), z.unknown());
export function checkDocument(ctx: CollectionAccess, data: unknown) {
  const { fields } = ctx.config;
  function valid(v: unknown, depth: number): boolean {
    return depth <= 48 && (!v || typeof v !== "object" || Object.entries(v).every(([key, child]) => !["__proto__", "constructor", "prototype"].includes(key) && valid(child, depth + 1)));
  }
  const value = documentContent.safeParse(data);
  if (!value.success || !valid(value.data, 0) || Object.keys(value.data).length !== Object.keys(fields).length ||
    Object.entries(fields).some(([k, type]) => {
      const v = value.data[k];
      return !Object.hasOwn(value.data, k) || v === null || (Array.isArray(v) ? "array" : typeof v) !== type;
    })) throw createError({ statusCode: 400, statusMessage: "Invalid collection record." });
  if (Buffer.byteLength(JSON.stringify(value.data)) > 20 * 1024 * 1024) throw createError({ statusCode: 413, statusMessage: "Document too large." });
  return value.data;
}
