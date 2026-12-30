import { LIGHT_WIDTH } from "@flawtrail/core";
import type { InternalApi } from "nitropack/types";

// Screenshots of an asset on its page. Their files have one address, which asks each time who may see which copy.

type Answer = InternalApi["/api/inventory/assets/:id/images"]["get"];
export type AssetImage = Answer["items"][number];
export type AssetImageRules = Answer["rules"];

/** `copy` is in the address so that a browser shows the new picture after something was blacked out. */
export function assetImageUrl(i: Pick<AssetImage, "id" | "copy">, o: { light?: boolean; download?: boolean } = {}): string {
  const q = new URLSearchParams({ ...(o.light && { w: String(LIGHT_WIDTH) }), ...(o.download && { download: "1" }), ...(i.copy && { copy: i.copy }) });
  return `/api/inventory/images/${encodeURIComponent(i.id)}/picture${q.size ? `?${q}` : ""}`;
}
/** The one before anything was blacked out. Only somebody who asks for it gets it, not a page that shows it. */
export const originalImage = (i: Pick<AssetImage, "id">): Promise<Blob> => $fetch<Blob>(`/api/inventory/images/${encodeURIComponent(i.id)}/original`, { responseType: "blob" });

export const imagePort = (i: Pick<AssetImage, "service">): string => (i.service ? `${i.service.port}/${i.service.transport}` : "");
/** Where on the asset it is: the service, and the page. */
export const imagePlace = (i: Pick<AssetImage, "service" | "endpoint">): string => [imagePort(i), i.endpoint ? `${i.endpoint.host}${i.endpoint.path}` : ""].filter(Boolean).join(" ");
export const imageName = (i: Pick<AssetImage, "caption" | "name">): string => i.caption || i.name || $t("inventory.images.one");
/** When it was taken, or when it came if nobody said. */
export const imageAt = (i: Pick<AssetImage, "capturedAt" | "addedAt">): string => i.capturedAt ?? i.addedAt;
export const exactTime = (at: string): string => formatDate(at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** The same page of the same service, as far as anybody has said. */
export const sameImagePlace = (a: AssetImage, b: AssetImage): boolean => a.id !== b.id && a.service?.id === b.service?.id && a.url === b.url && (!!a.url || a.caption === b.caption);

/** The one to put beside it: the same place on the asset, the time before. Otherwise the next in line. */
export function imageBefore(i: AssetImage, all: readonly AssetImage[]): AssetImage | null {
  const others = all.filter((x) => x.id !== i.id);
  const older = others.filter((x) => imageAt(x) <= imageAt(i)).sort((a, b) => imageAt(b).localeCompare(imageAt(a)));
  return older.find((x) => sameImagePlace(x, i)) ?? others.find((x) => sameImagePlace(x, i)) ?? older[0] ?? others[0] ?? null;
}

const EXTENSION = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" } as const;
export const imageAccept = (rules: AssetImageRules): string => rules.formats.map((f) => EXTENSION[f]).join(",");
export const isImageFile = (f: File, rules: AssetImageRules): boolean => rules.formats.some((x) => EXTENSION[x] === f.type);
export const imageFormats = (rules: AssetImageRules): string => formatList(rules.formats.map((f) => (f === "webp" ? "WebP" : f.toUpperCase())));

/** Sends a picture with what is known about it. What goes wrong is said by whoever asked. */
export async function sendImage(assetId: string, file: File, about: Record<string, unknown>): Promise<{ id: string; already: boolean }> {
  const form = new FormData();
  form.append("file", file);
  form.append("about", JSON.stringify(about));
  return $fetch<{ id: string; already: boolean }>(`/api/inventory/assets/${assetId}/images`, { method: "POST", body: form });
}

/** What a file is about, from its name: customer-portal_sign-in.png. */
export const captionFrom = (fileName: string): string => fileName.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").slice(0, 120);

/**
 * Blacks something out in a picture that is there already. Everybody sees the new copy from then on. Whoever may see
 * originals starts from the original again; for the others what is hidden stays hidden.
 */
export function blackOutAssetImage(i: AssetImage, originals: boolean, replaced: () => void) {
  const readable = (e: unknown): never => {
    throw new Error(errorMessage(e));
  };
  editPicture({
    name: "screenshot",
    action: $t("inventory.images.saveCopy"),
    notes: [{ text: $t(i.sentTo.length ? "inventory.images.noteSent" : "inventory.images.noteCopy"), warning: i.sentTo.length > 0 }],
    load: () => (originals && i.redacted ? originalImage(i) : $fetch<Blob>(assetImageUrl(i), { responseType: "blob" })).catch(readable),
    save: async (file) => {
      const form = new FormData();
      form.append("file", file!);
      form.append("copy", i.copy);
      await $fetch(`/api/inventory/images/${i.id}/redacted`, { method: "POST", body: form }).catch(readable);
      toast.success($t("inventory.images.saved"));
      replaced();
    },
  });
}
