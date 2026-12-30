import { imageSize } from "../image-size";
import type { Policy } from "./policy";

// Whether a picture can be a screenshot of an asset. What it is comes from its bytes, never from its name.

export type ImageFormat = Policy["images"]["formats"][number];
export type ImageProblem = { why: "format"; formats: ImageFormat[] } | { why: "size"; maxMb: number } | { why: "pixels" } | { why: "broken" };

/** A long page is higher than any screen. More than this is made to stop whatever opens it. */
const SIDE = 32_767;
const PIXELS = 120_000_000;

export function imageFormat(b: Uint8Array): ImageFormat | null {
  const is = (at: number, ...bytes: number[]) => bytes.every((x, i) => b[at + i] === x);
  if (is(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (is(0, 0xff, 0xd8, 0xff)) return "jpeg";
  if (is(0, 0x47, 0x49, 0x46, 0x38)) return "gif";
  if (is(0, 0x52, 0x49, 0x46, 0x46) && is(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  return null;
}

/** What is wrong with it, or null. */
export function imageProblem(b: Uint8Array, rules: Policy["images"]): ImageProblem | null {
  const format = imageFormat(b);
  if (!format || !rules.formats.includes(format)) return { why: "format", formats: rules.formats };
  if (b.length > rules.maxMb * 1024 * 1024) return { why: "size", maxMb: rules.maxMb };
  const size = imageSize(b, `image/${format}`);
  if (!size || !size.width || !size.height) return { why: "broken" };
  return size.width > SIDE || size.height > SIDE || size.width * size.height > PIXELS ? { why: "pixels" } : null;
}
