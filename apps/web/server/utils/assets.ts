import { AssetError, readAssetFile, readLight, removeUnneededFiles, removeUnusedEvidence, storeAsset as store, type AssetKind } from "@flawtrail/db";

// Upload storage lives in @flawtrail/db (shared with the PDF worker); these
// wrappers turn its errors into HTTP errors.

export type { AssetKind };

function asHttp(e: unknown): never {
  if (!(e instanceof AssetError)) throw e;
  // For whoever runs the server; the file that asked for it only shows as missing.
  if (e.status >= 500) console.error("[files]", e.message, e.cause ?? "");
  throw createError({ statusCode: e.status, statusMessage: e.message });
}

export const storeAsset = (buf: Buffer, o: Parameters<typeof store>[1]) => store(buf, o).catch(asHttp);

export const readAsset = (path: string): Promise<Buffer> => readAssetFile(path).catch(asHttp);

/** The light copy of a picture (`hasLight`), or null when it is gone. */
export const readLightCopy = (path: string): Promise<Buffer | null> => readLight(path).catch(asHttp);

/** False when something still shows it. Fails when the storage doesn't let go of the file: the record stays then. */
export const deleteUnusedEvidence = (id: string): Promise<boolean> => removeUnusedEvidence(id).catch(asHttp);

/**
 * After evidence was removed, its files go too, unless something still shows
 * them. The evidence is gone either way, so a storage that doesn't answer is
 * for whoever runs the server.
 */
export async function clearEvidenceFiles(assetIds: (string | null)[], paths: string[] = []): Promise<void> {
  const failed = (e: unknown) => console.error("[files] files of removed evidence could not be deleted", e);
  for (const id of new Set(assetIds)) if (id) await removeUnusedEvidence(id).catch(failed);
  await removeUnneededFiles(paths).catch(failed);
}
