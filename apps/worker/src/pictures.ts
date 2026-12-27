import { drawAgain } from "@flawtrail/core";
import { withPage } from "./pdf";

// Pictures drawn by Chrome, for Word files and for the light copies people look at. It loads
// nothing else meanwhile. Pictures go in and come out as text, because that is all it takes.

/** Chrome opens no larger ones without filling its memory. A tiny file can say that it is one. */
export const MAX_PIXELS = 100_000_000;

export interface Raw {
  mime: string;
  data: Buffer;
}
/** `width` and `height`: of the picture it was made from, the right way up. */
export type Drawn = Raw & { width: number; height: number };

export interface Painter {
  /** For a report, by `drawAgain`. Null when Chrome can't read it. */
  again: (picture: Raw, o: { pixels: number; small: boolean; drawing?: boolean }) => Promise<Drawn | null>;
  /** At most so many pixels wide and without loss, as a PNG or WebP, whichever is smaller. */
  light: (picture: Raw, width: number) => Promise<Drawn | null>;
}

/** Runs in the page, so it uses nothing from outside of it. */
async function drawLight(img: HTMLImageElement, most: number): Promise<Blob> {
  const { naturalWidth, naturalHeight } = img;
  const scale = Math.min(1, most / naturalWidth);
  const paper = (width: number, height: number, alpha: boolean) => {
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
    const g = canvas.getContext("2d", { alpha })!;
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { canvas, g };
  };
  const solid = paper(64, 64, true).g.getImageData(0, 0, 64, 64).data.every((n, i) => i % 4 !== 3 || n === 255);
  const { canvas } = paper(naturalWidth * scale, naturalHeight * scale, !solid);
  const [png, webp] = await Promise.all([
    canvas.convertToBlob({ type: "image/png" }),
    // Without loss when the quality is 1. Not for a side of more than 16,383 pixels.
    canvas.convertToBlob({ type: "image/webp", quality: 1 }).catch(() => null),
  ]);
  const exact = webp && new TextDecoder("latin1").decode(await webp.slice(0, 1024).arrayBuffer()).includes("VP8L");
  return exact && webp.size < png.size ? webp : png;
}

type Drawing = { drawAgain: typeof drawAgain; drawLight: typeof drawLight };

export function withPainter<T>(work: (paint: Painter) => Promise<T>): Promise<T> {
  return withPage(
    () => false,
    async (page) => {
      // tsx gives a function with a name something the page doesn't have.
      await page.evaluate(`globalThis.__name = (f) => f; Object.assign(globalThis, { drawAgain: ${drawAgain}, drawLight: ${drawLight} }); 0`);
      const draw = async ({ mime, data }: Raw, how: { again: { pixels: number; small: boolean; drawing?: boolean } } | { light: number }): Promise<Drawn | null> => {
        const drawn = await page.evaluate(
          async (address, how) => {
            const img = new Image();
            img.src = address;
            const read = await img.decode().then(
              () => true,
              () => false,
            );
            const { naturalWidth: width, naturalHeight: height } = img;
            if (!read || !width || !height) return null;
            const { drawAgain, drawLight } = globalThis as unknown as Drawing;
            const file = "light" in how ? await drawLight(img, how.light) : await drawAgain(img, { width, height, ...how.again });
            const reader = new FileReader();
            reader.readAsDataURL(file);
            await new Promise((done) => (reader.onloadend = done));
            return { width, height, mime: file.type, text: String(reader.result).split(",")[1]! };
          },
          `data:${mime};base64,${data.toString("base64")}`,
          how,
        );
        return drawn && { width: drawn.width, height: drawn.height, mime: drawn.mime, data: Buffer.from(drawn.text, "base64") };
      };
      return work({ again: (picture, again) => draw(picture, { again }), light: (picture, light) => draw(picture, { light }) });
    },
  );
}
