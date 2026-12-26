import type { PictureNote } from "~/composables/usePictureEditor";
import type { FindingEvidence } from "./finding-types";

// Blacking out something in a picture that is already on a finding. The new
// picture takes its place, and the original is deleted unless a delivered
// report shows it. Whoever saves hears that first.

/** GET /api/evidence/:id/picture */
export interface PictureUses {
  versions: string[];
  alsoOn: string[];
  elsewhere: boolean;
  exports: number;
}

const list = (items: string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

export function pictureNotes(u: PictureUses): PictureNote[] {
  const notes: PictureNote[] = [];
  if (u.versions.length) {
    const many = u.versions.length > 1;
    notes.push({ text: `Report version${many ? "s" : ""} ${list(u.versions)} ${many ? "were" : "was"} delivered with this picture and still show${many ? "" : "s"} the original. ${many ? "Their PDFs" : "The PDF"} can't be changed.`, warning: true });
  }
  if (u.elsewhere) notes.push({ text: "This picture is also used where you can't change it, so the original is kept there.", warning: true });
  if (u.exports) notes.push({ text: `${u.exports === 1 ? "A PDF or Word file" : `${u.exports} PDF or Word files`} of the unfinished report made since this was added may show the original.`, warning: true });
  if (u.alsoOn.length) notes.push({ text: `The same picture is on ${list(u.alsoOn)}. It is replaced there too.` });
  if (!u.versions.length && !u.elsewhere) notes.push({ text: "Saving deletes the original for good." });
  return notes;
}

export function markUpEvidence(item: FindingEvidence, replaced: () => void) {
  const original = item.assetId!;
  const readable = (e: unknown): never => {
    throw new Error(errorMessage(e));
  };
  const notes = ref<PictureNote[]>([]);
  editPicture({
    name: "screenshot",
    action: "Replace the picture",
    notes,
    load: async () => {
      // Both before it can be saved: nobody should learn afterwards where the original stays.
      const [uses, picture] = await Promise.all([$fetch<PictureUses>(`/api/evidence/${item.id}/picture`), $fetch<Blob>(findingAssetUrl(original), { responseType: "blob" })]).catch(readable);
      notes.value = pictureNotes(uses);
      return picture;
    },
    save: async (file) => {
      const { id } = await uploadEvidence(file!);
      const r = await $fetch<{ original: "deleted" | "kept" | "failed" | "same"; versions: string[] }>(`/api/evidence/${item.id}/picture`, { method: "POST", body: { assetId: id, replaces: original } }).catch((e) => {
        discardUpload(id);
        return readable(e);
      });
      if (r.original === "failed") toast.error("Picture replaced, but the original couldn't be deleted", { description: "Nobody can open it here any more. Ask an administrator to look at the server's log." });
      else toast.success("Picture replaced", { description: r.original === "deleted" ? "The original is deleted." : r.versions.length ? `Only report version ${list(r.versions)} still shows the original.` : r.original === "kept" ? "The original is kept where you can't change it." : undefined });
      replaced();
    },
  });
}
