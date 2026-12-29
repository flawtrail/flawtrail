/** How many pixels a picture has, as its file says. Null for a drawing, and when it can't be read. */
export function imageSize(file: Uint8Array, mime: string): { width: number; height: number } | null {
  const b = new DataView(file.buffer, file.byteOffset, file.byteLength);
  try {
    if (mime === "image/png") return { width: b.getUint32(16), height: b.getUint32(20) };
    if (mime === "image/gif") return { width: b.getUint16(6, true), height: b.getUint16(8, true) };
    if (mime === "image/webp") {
      const chunk = String.fromCharCode(...file.subarray(12, 16));
      const three = (at: number) => b.getUint16(at, true) | (b.getUint8(at + 2) << 16);
      if (chunk === "VP8X") return { width: 1 + three(24), height: 1 + three(27) };
      if (chunk === "VP8 ") return { width: b.getUint16(26, true) & 0x3fff, height: b.getUint16(28, true) & 0x3fff };
      if (chunk === "VP8L") {
        const n = b.getUint32(21, true);
        return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 };
      }
    }
    if (mime === "image/jpeg") {
      let i = 2;
      while (i < file.length) {
        if (file[i] !== 0xff) return null;
        const marker = file[i + 1]!;
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: b.getUint16(i + 5), width: b.getUint16(i + 7) };
        i += 2 + b.getUint16(i + 2);
      }
    }
  } catch {
    return null;
  }
  return null;
}
