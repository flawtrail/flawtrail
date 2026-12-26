import type { MaybeRef } from "vue";

// The picture editor: one for the whole app, in the layout (AppPictureEditor).

export interface PictureNote {
  text: string;
  warning?: boolean;
}

export interface PictureToEdit {
  load: () => Promise<Blob>;
  name: string;
  /** On the button that saves. */
  action: string;
  /** It may also be used without a mark. `save` then gets null. */
  optional?: boolean;
  /** The upload limit of what it is for. Evidence, when nothing is said. */
  maxBytes?: number;
  notes?: MaybeRef<PictureNote[]>;
  /** What it throws is shown, and the editor stays open. */
  save: (file: File | null) => Promise<void>;
  /** When it has closed, saved or not. */
  closed?: () => void;
}

let opened = 0;
export const pictureToEdit = shallowRef<(PictureToEdit & { id: number }) | null>(null);

export function editPicture(p: PictureToEdit) {
  pictureToEdit.value = { ...p, id: ++opened };
}

/**
 * Edit a picture that is still only here, so that what is hidden never leaves
 * the browser. Null when they closed it without saving. With `optional` they may
 * also use it as it is.
 */
export function markUpFile(file: File, o: Pick<PictureToEdit, "action" | "optional" | "maxBytes">): Promise<File | null> {
  return new Promise((resolve) => {
    // The new picture is there before the editor starts to close: whoever is quick
    // to press the next button must not send the old one.
    editPicture({ ...o, load: async () => file, name: file.name, save: async (f) => resolve(f ?? file), closed: () => resolve(null) });
  });
}

/** A picture for a text, on its way in: a chance to black something out before it is uploaded. Null when they changed their mind. */
export async function pictureForText(file: File, engagementId: string) {
  const f = canMarkUp(file) ? await markUpFile(file, { action: "Insert", optional: true, maxBytes: 15 * 1024 * 1024 }) : file;
  if (!f) return null;
  const a = await uploadAsset(f, "image", engagementId);
  return { assetId: a.id, src: a.url, width: a.width, height: a.height };
}

/** Whether the editor can open it. An SVG is a drawing, not pixels. */
export const canMarkUp = (file: File | null | undefined) => !!file && /^image\/(png|jpeg|gif|webp)$/.test(file.type);
