import { z } from "zod";
import { PROOF_IMAGE_MAX_BYTES } from "./ai-finding";

// Files that go with a description in the theme and component designers: a
// logo to use, or a screenshot or PDF pages of a document to follow. The
// browser turns all of them into pictures, so every provider can read them.
// They are sent to the provider and not kept; only a picture that ends up in
// a theme is uploaded, by the designer.

export const DESIGN_PICTURES_MAX = 8;

export const designPictureSchema = z.object({
  name: z.string().trim().max(200).default(""),
  /** Which page of a PDF this is. Those are examples: a theme can't use them. */
  page: z.number().int().min(1).max(100_000).nullable().default(null),
  /** The main colours, largest area first: a model can't read exact ones off a picture. */
  colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/)).max(12).default([]),
  /** Base64, without a data: prefix. */
  image: z.string().min(1).max(Math.ceil((PROOF_IMAGE_MAX_BYTES * 4) / 3) + 4),
});
export type DesignPicture = z.infer<typeof designPictureSchema>;

export const designPicturesSchema = z.array(designPictureSchema).max(DESIGN_PICTURES_MAX, `Use up to ${DESIGN_PICTURES_MAX} pictures and pages.`).default([]);

/** What a picture is called in the prompt, and in a proposal until it is uploaded. */
export const attachmentName = (index: number) => `attachment-${index + 1}`;

/** The pictures as the prompt lists them; the pictures themselves come before it, under the same names. */
export function attachmentList(pictures: readonly Pick<DesignPicture, "name" | "page" | "colors">[]): string {
  if (!pictures.length) return "";
  const rows = pictures.map((p, i) => {
    const name = p.name.replace(/[<>"\s]+/g, " ").trim();
    return `- ${attachmentName(i)}: ${p.page ? `page ${p.page} of the document` : "the picture"} "${name}"${p.colors.length ? `, main colours ${p.colors.join(" ")}` : ""}`;
  });
  return `<attachments>\n${rows.join("\n")}\n</attachments>`;
}
