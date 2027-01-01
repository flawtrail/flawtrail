import { and, or, type Row, type Where } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import type { SessionUser } from "./auth";
import { activePlugin } from "./plugins/active";
import { onTeam, openPlace } from "./plugins/place";

// A board is always private to one team scope. Plugin scripts and API tokens
// have no route to the canvas, its history, or the embedded raster files.
export const BOARD_PLUGIN = "whiteboards";
export async function boardUser(event: H3Event) {
  const user = await requireUser(event);
  if (user.outside || user.kind !== "human" || user.tokenId || !onTeam(user)) throw sayError(404, "boards.missing");
  const config = (await activePlugin(BOARD_PLUGIN))?.package.manifest.whiteboards;
  if (!config) throw sayError(404, "boards.missing");
  setHeader(event, "Cache-Control", "private, no-store");
  return { user, config };
}

export const boardOwner = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("customer"), id: z.string().min(1).max(64) }),
  z.object({ kind: z.literal("engagement"), id: z.string().min(1).max(64) }),
  z.object({ kind: z.literal("finding"), id: z.string().min(1).max(64) }),
]);
export const boardTitle = z.string().trim().min(1).max(120);
export type BoardOwner = z.infer<typeof boardOwner>;
export function boardScope(row: Pick<Row<"PluginDocument">, "customerId" | "findingId" | "engagementId">): BoardOwner {
  if (row.findingId) return { kind: "finding", id: row.findingId };
  if (row.engagementId) return { kind: "engagement", id: row.engagementId };
  return { kind: "customer", id: row.customerId! };
}

export const boardEngagements = (user: SessionUser): Where<"Engagement"> =>
  (e) => and(fullScope(user)(e), e.pluginsExcluded.eq(false), e.lock.eq(""));
export const boardCustomers = (user: SessionUser): Where<"Customer"> =>
  (c) => user.vendorId ? c.id.in([]) : customerScope(user)(c);
export const visibleBoards = (user: SessionUser): Where<"PluginDocument"> => {
  const engagements = boardEngagements(user);
  return (d) => and(d.pluginId.eq(BOARD_PLUGIN), or(d.customer.some(boardCustomers(user)), d.engagement.some(engagements),
    d.finding.some((f) => f.engagement.some(engagements))));
};

export async function boardAccess(user: SessionUser, owner: BoardOwner, write = false) {
  let customerId: string | null;
  let engagementId: string | null = null;
  let writable = false;
  let label: string;
  if (owner.kind === "customer") {
    const c = await db.Customer.where(boardCustomers(user)).first({ id: owner.id });
    if (!c) throw sayError(404, "boards.missing");
    customerId = c.id;
    writable = !c.archived && can(user, "findings.write");
    label = c.name;
  } else {
    const { engagement, finding } = await openPlace(user, owner.kind === "finding" ? { findingId: owner.id } : { engagementId: owner.id });
    if (!engagement || engagement.view !== "full" || engagement.engagement.lock || (finding && finding.view !== "full")) throw sayError(404, "boards.missing");
    customerId = engagement.engagement.customerId;
    engagementId = engagement.engagement.id;
    writable = finding ? finding.canEdit : engagement.canWrite;
    label = finding ? finding.finding.title : engagement.engagement.title;
  }
  if (write && !writable) throw sayError(403, "boards.readOnly");
  return { customerId, engagementId, writable, label, owner };
}

export async function openBoard(event: H3Event, write = false) {
  const { user, config } = await boardUser(event);
  const id = param(event);
  const row = await db.PluginDocument.where(visibleBoards(user)).select("id", "customerId", "engagementId", "findingId", "title", "revision", "updatedAt", "author").first({ id });
  if (!row) throw sayError(404, "boards.missing");
  const access = await boardAccess(user, boardScope(row), write);
  return { user, config, row, access };
}

export function boardActivity(event: H3Event, user: SessionUser, access: Awaited<ReturnType<typeof boardAccess>>, id: string, operation: string) {
  return recordActivity(event, {
    actor: user, entityType: "plugin", entityId: BOARD_PLUGIN, action: "used_plugin",
    engagementId: access.engagementId, findingId: access.owner.kind === "finding" ? access.owner.id : null,
    metadata: { name: "Whiteboards", operation, documentId: id, scope: access.owner.kind },
  });
}

// Keep only portable scene data. No external embeds, active SVGs or remote
// images. Record links are resolved by the app and checked at their destination.
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).refine((s) => !Object.hasOwn(Object.prototype, s));
const raster = z.string().regex(/^data:image\/(?:png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+=*$/);
export const boardScene = z.strictObject({
  elements: z.array(z.looseObject({
    id: key,
    type: z.enum(["rectangle", "diamond", "ellipse", "text", "line", "arrow", "freedraw", "image", "frame"]),
    x: z.number(), y: z.number(), width: z.number(), height: z.number(),
    version: z.int().positive(), versionNonce: z.int(),
    link: z.string().regex(/^\/(?:systems|findings|api\/assets)\/[a-zA-Z0-9_-]{1,64}$/).nullish(),
  })).max(10000),
  files: z.record(key, z.looseObject({ id: key, dataURL: raster, mimeType: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif"]) })),
  background: z.string().regex(/^#[0-9a-f]{6}$/i),
}).refine((s) => Buffer.byteLength(JSON.stringify(s)) <= 16 * 1024 * 1024, "Drawings can be up to 16 MB.");
export const boardPreview = z.union([z.literal(""), raster.max(180000)]);
export const boardConflict = () => sayError(409, "boards.conflict");
