import { imageProblem, type Policy } from "@flawtrail/core/inventory";
import { always, everything, sniffMime, storeAsset as store, type Row, type Where } from "@flawtrail/db";
import { addImage, inventoryPolicy, type By, type NewImage } from "@flawtrail/db/inventory";
import type { H3Event } from "h3";
import { z } from "zod";
import type { SessionUser } from "../auth";
import { findingsOf } from "./findings";

// Screenshots of assets for a request: who sees which of the two files of a picture, and what may leave the inventory.
//
// Inside the team everybody who sees the asset sees its pictures. Once something was blacked out in one they see that copy,
// and the original is for those who may see originals. Outside the team a picture is only there after somebody shared it.

export type Image = Row<"InventoryImage">;
export type Shared = { findingId: string; evidenceId: string; at: string; byId: string };

/** Pictures: those outside see the ones that were shared with them. */
export const imagesFor = (user: SessionUser): Where<"InventoryImage"> => (i) => (user.outside ? i.visibility.eq("shared") : everything());

export async function requireImage(event: H3Event, need?: keyof InventoryMay): Promise<{ user: SessionUser; image: Image; asset: Row<"InventoryAsset"> }> {
  const user = await requireInventory(event, need);
  const found = await db.InventoryImage.where({ id: param(event) }).where(imagesFor(user)).where((i) => i.asset.some((a) => inventoryScope(user)(a))).include("asset", (a) => always(a)).first();
  if (!found) throw sayError(404, "missing.screenshot");
  const { asset, ...image } = found;
  return { user, image, asset };
}

/** Somebody takes a picture with them, which is more than looking at it. */
export async function imageTaken(event: H3Event, user: SessionUser, asset: Pick<Row<"InventoryAsset">, "id" | "key">): Promise<void> {
  askedForByPerson(event);
  await recordActivity(event, { actor: user, action: "downloaded_asset_image", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key } });
}

/** The file that somebody gets when they look at it, and whether that is the one before anything was blacked out. */
export const shownFile = (i: Pick<Image, "fileId" | "redactedId">): string => i.redactedId ?? i.fileId;

/** Sends one of its files. Where and with what it was taken stays here for those outside the team. */
export function sendImageFile(event: H3Event, user: SessionUser, asset: Pick<Row<"InventoryAsset">, "key">, file: Row<"Asset">, stored: Buffer, download: boolean): Buffer {
  const bytes = user.outside ? withoutMetadata(stored) : stored;
  const mime = sniffMime(bytes) ?? file.mime;
  setResponseHeaders(event, {
    "Content-Type": mime,
    "Content-Length": String(bytes.length),
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
    "Content-Disposition": contentDisposition(user.outside || !file.originalName ? `${asset.key.replace(/[^\w.-]+/g, "-")}.${EXTENSIONS[mime] ?? "png"}` : file.originalName, download ? "attachment" : "inline"),
  });
  return bytes;
}

const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

/** Everything on the pages about the pictures of an asset. */
export async function imagesOf(user: SessionUser, assetId: string) {
  const rows = await db.InventoryImage.where({ assetId }).where(imagesFor(user)).orderBy((i) => i.createdAt.desc()).limit(1000)
    .include("file", (f) => always(f)).include("redacted").include("service", (s) => s.select("id", "port", "transport", "name")).include("endpoint", (e) => e.select("id", "host", "path")).all();
  const inside = !user.outside;
  const sharedOf = (i: Image) => (i.sharedAs ?? []) as Shared[];
  const evidence = inside ? await db.Evidence.where((e) => e.id.in([...new Set(rows.flatMap((i) => [...sharedOf(i).map((s) => s.evidenceId), ...(i.evidenceId ? [i.evidenceId] : [])]))])).select("id", "findingId").all() : [];
  const findingIn = new Map(evidence.map((e) => [e.id, e.findingId]));
  const [findings, people, sources] = await Promise.all([
    findingsOf(user, [...new Set(evidence.map((e) => e.findingId))]),
    inside ? db.User.where((u) => u.id.in([...new Set(rows.flatMap((i) => (i.addedById ? [i.addedById] : [])))])).select("id", "name", "kind").all() : [],
    db.InventorySource.where((s) => s.id.in([...new Set(rows.flatMap((i) => (i.sourceId ? [i.sourceId] : [])))])).select("id", "name", "kind").all(),
  ]);
  const about = (evidenceId: string | null) => findings.get((evidenceId && findingIn.get(evidenceId)) || "") ?? null;
  // The one that stands for the asset comes first, then the newest.
  const at = (i: Image) => (i.capturedAt ?? i.createdAt).getTime();
  return rows.sort((a, b) => Number(b.primary) - Number(a.primary) || at(b) - at(a)).map((i) => {
    const file = i.redacted ?? i.file;
    const source = sources.find((s) => s.id === i.sourceId);
    return {
      id: i.id,
      caption: i.caption,
      url: i.url,
      service: i.service,
      endpoint: i.endpoint,
      primary: i.primary,
      shared: i.visibility === "shared",
      capturedAt: i.capturedAt?.toISOString() ?? null,
      addedAt: i.createdAt.toISOString(),
      width: file.width,
      height: file.height,
      size: file.size,
      redacted: inside && !!i.redactedId,
      /** For whoever changes it: which copy they looked at. It opens nothing. */
      copy: i.redactedId ?? "",
      name: inside ? i.file.originalName : `${i.id}.${EXTENSIONS[file.mime] ?? "png"}`,
      sha256: inside ? file.sha256 : "",
      source: inside && source ? { name: source.name, kind: source.kind } : null,
      by: people.find((p) => p.id === i.addedById) ?? null,
      from: about(i.evidenceId),
      sentTo: sharedOf(i).flatMap((s) => { const f = about(s.evidenceId); return f ? [{ ...f, at: s.at }] : []; }),
    };
  });
}
export type ImageOnPage = Awaited<ReturnType<typeof imagesOf>>[number];

// ── Coming in ──

/** Says no to what the settings don't take, in words. */
export function assertImage(file: Buffer, rules: Policy["images"]): void {
  const problem = imageProblem(file, rules);
  if (!problem) return;
  if (problem.why === "format") throw sayError(415, "inventory.image.format", { formats: problem.formats.map((f) => (f === "webp" ? "WebP" : f.toUpperCase())).join(", ") });
  if (problem.why === "size") throw sayError(413, "inventory.image.size", { max: problem.maxMb });
  throw sayError(415, `inventory.image.${problem.why}`);
}

export const imageAbout = z.object({
  caption: z.string().trim().max(300).default(""),
  /** What was open. Text: nothing here goes there. */
  url: z.string().trim().max(2000).default(""),
  serviceId: z.string().max(64).nullable().default(null),
  endpointId: z.string().max(64).nullable().default(null),
  capturedAt: z.iso.datetime({ offset: true }).nullable().default(null),
});

/** The service and the page have to be on this asset. */
export async function assertPlace(assetId: string, o: { serviceId?: string | null; endpointId?: string | null }): Promise<void> {
  if (o.serviceId && !(await db.InventoryService.where({ id: o.serviceId, assetId }).select("id").first())) throw sayError(400, "inventory.image.service");
  if (o.endpointId && !(await db.InventoryEndpoint.where({ id: o.endpointId }).where((e) => e.service.some({ assetId })).select("id").first())) throw sayError(400, "inventory.image.service");
}

/** Keeps a picture with an asset, whoever it comes from: a person, an agent, a plugin or a finding. The caller has asked whether they may. */
export async function takeImage(asset: Pick<Row<"InventoryAsset">, "id" | "customerId">, o: Omit<NewImage, "capturedAt"> & { capturedAt?: string | Date | null }, by: By, userId: string | null) {
  const policy = await inventoryPolicy(db, asset.customerId);
  assertImage(o.file, policy.images);
  await assertPlace(asset.id, o);
  const capturedAt = o.capturedAt ? new Date(o.capturedAt) : null;
  // A clock that runs ahead isn't proof of anything.
  return addImage(asset, { ...o, name: o.name.replace(/^.*[\\/]/, "").replace(/\p{Cc}/gu, "").slice(-200), capturedAt: capturedAt && capturedAt.getTime() > Date.now() ? new Date() : capturedAt }, by, userId);
}

/** One file from a form, and the fields beside it. */
export async function readPicture(event: H3Event, user: SessionUser): Promise<{ file: Buffer; name: string; fields: Record<string, string> }> {
  // Before it is in memory.
  if (Number(getHeader(event, "content-length") ?? 0) > 26 * 1024 * 1024) throw sayError(413, "inventory.image.size", { max: 25 });
  await throttle(event, `upload:${user.id}`, { limit: 300, windowMs: 60_000, lockMs: 60_000 });
  const parts = (await readMultipartFormData(event)) ?? [];
  const file = parts.find((p) => p.name === "file" && p.data?.length);
  if (!file) throw sayError(400, "inventory.image.none");
  return { file: file.data, name: file.filename ?? "", fields: Object.fromEntries(parts.flatMap((p) => (p.name && p.name !== "file" ? [[p.name, p.data.toString("utf8")]] : []))) };
}

/** What is in a field of a form, or nothing when it isn't JSON. */
export function jsonIn(text = "{}"): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ── Going out ──

/** Only a copy that somebody looked at goes to others: where something was blacked out, or that they say has nothing to hide. */
export async function assertMayShare(image: Image, customerId: string | null, checked: boolean): Promise<void> {
  const { images } = await inventoryPolicy(db, customerId);
  if (!images.share) throw sayError(403, "inventory.image.sharingOff");
  if (images.shareRedactedOnly && !image.redactedId && !checked) throw sayError(400, "inventory.image.check");
}

/** The picture as evidence: a file of its own, without where and with what it was taken. */
export async function asEvidence(image: Image, name: string, userId: string) {
  const file = await db.Asset.first({ id: shownFile(image) });
  if (!file) throw sayError(404, "missing.screenshot");
  const bytes = withoutMetadata(await readAsset(file.path));
  if (!sniffMime(bytes)) throw sayError(415, "inventory.image.broken");
  return store(bytes, { kind: "evidence", originalName: name, userId });
}
