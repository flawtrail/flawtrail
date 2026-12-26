import { sniffMime } from "@flawtrail/db";
import type { AiImage } from "./types";

const MIMES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

/** A picture for the provider, once its bytes show that it is one. */
export function aiImage(base64: string, label: string): AiImage {
  const buf = Buffer.from(base64, "base64");
  const mime = MIMES.find((m) => m === sniffMime(buf));
  if (!mime) throw createError({ statusCode: 400, statusMessage: "A picture must be a PNG, JPEG, GIF or WebP image." });
  // Encoded again, so nothing but base64 gets through.
  return { label, mime, data: buf.toString("base64") };
}
