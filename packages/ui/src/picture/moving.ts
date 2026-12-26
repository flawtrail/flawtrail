// Whether a picture moves. Editing keeps its first frame only, and people
// should hear that before they save.

const text = (b: Uint8Array, at: number, length: number) => String.fromCharCode(...b.subarray(at, at + length));

export function isMoving(b: Uint8Array): boolean {
  if (text(b, 0, 4) === "GIF8") return gifFrames(b) > 1;
  if (text(b, 0, 4) === "RIFF" && text(b, 8, 8) === "WEBPVP8X") return (b[20]! & 2) > 0;
  if (text(b, 1, 3) === "PNG") return movingPng(b);
  return false;
}

/** Counts to two at most. */
function gifFrames(b: Uint8Array): number {
  const table = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  const skipBlocks = (at: number) => {
    while (at < b.length && b[at]) at += b[at]! + 1;
    return at + 1;
  };
  let frames = 0;
  for (let at = 13 + table(b[10] ?? 0); at < b.length && frames < 2; ) {
    if (b[at] === 0x21) at = skipBlocks(at + 2);
    else if (b[at] === 0x2c) {
      frames++;
      at = skipBlocks(at + 11 + table(b[at + 9] ?? 0));
    } else break;
  }
  return frames;
}

/** An animated PNG says so before its first pixels. */
function movingPng(b: Uint8Array): boolean {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 8; at + 12 <= b.length; at += 12 + view.getUint32(at)) {
    const chunk = text(b, at + 4, 4);
    if (chunk === "acTL") return true;
    if (chunk === "IDAT") return false;
  }
  return false;
}
