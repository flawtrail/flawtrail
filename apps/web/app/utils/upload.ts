export interface UploadedAsset {
  id: string;
  url: string;
  mime: string;
  width: number | null;
  height: number | null;
  name: string;
}

/**
 * Upload one file to the asset store. Throws an Error with a readable message.
 * Images pasted into a finding or report section pass their engagement: they
 * then load only for people who can open it.
 */
export async function uploadAsset(file: File, kind: "image" | "logo" | "font", engagementId?: string): Promise<UploadedAsset> {
  const form = new FormData();
  form.append("file", file);
  form.append("kind", kind);
  if (engagementId) form.append("engagement", engagementId);
  return $fetch<UploadedAsset>("/api/assets", { method: "POST", body: form }).catch((e) => {
    throw new Error(errorMessage(e, "The upload failed."));
  });
}
