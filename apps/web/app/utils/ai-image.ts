import { PROOF_IMAGE_MAX_BYTES } from "@flawtrail/core";

/** Longest side the assistant can make use of. */
const MAX_SIDE = 2400;

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^[^,]*,/, ""));
    r.onerror = () => reject(new Error("The picture couldn't be read."));
    r.readAsDataURL(blob);
  });

/** A canvas as a base64 JPEG for the assistant. */
export async function canvasForAi(canvas: HTMLCanvasElement, name: string): Promise<string> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob || blob.size > PROOF_IMAGE_MAX_BYTES) throw new Error(`${name} is too large. Crop it to the part that matters.`);
  return toBase64(blob);
}

/** Put a colour behind what is drawn. JPEG has no transparency. */
export function paintBehind(canvas: HTMLCanvasElement, color: string) {
  const g = canvas.getContext("2d")!;
  g.globalCompositeOperation = "destination-over";
  g.fillStyle = color;
  g.fillRect(0, 0, canvas.width, canvas.height);
}

/** A screenshot as base64, scaled down if it is larger than the assistant can use. The evidence keeps the original. */
export async function imageForAi(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error(`${file.name} isn't a picture this browser can read.`);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= PROOF_IMAGE_MAX_BYTES) return toBase64(file);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  paintBehind(canvas, "#fff");
  return canvasForAi(canvas, file.name);
}
