/**
 * Which bytes a Range header asks for. Null: send the whole file, as for a header that is
 * wrong or asks for several parts. "none": the file has no such bytes.
 */
export function askedPart(header: string, size: number): { from: number; to: number } | "none" | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return null;
  // "bytes=-500" is the last 500.
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m[1] && m[2] && Number(m[2]) < from) return null;
  return from >= size ? "none" : { from, to };
}
