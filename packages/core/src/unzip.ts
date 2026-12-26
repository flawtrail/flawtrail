// Reads ZIP files that people hand in, in the browser and on the server. What
// is in one can be anything: nothing is unpacked beyond what its own list says,
// its names are only ever compared or shown, never used as a place to write to,
// and one file is unpacked at a time, when somebody asks for it.

export interface ZipEntry {
  /** Where it is in the archive, with forward slashes. */
  path: string;
  /** Bytes when unpacked. */
  size: number;
  locked: boolean;
  /** Unpacks it. Fails when it turns out to be larger or smaller than it said. */
  read(): Promise<Uint8Array<ArrayBuffer>>;
}

/** What systems leave in folders and archives. */
export const JUNK = /(?:^|\/)(?:__MACOSX|\.[^/]+|node_modules|Thumbs\.db|desktop\.ini)(?:\/|$)/i;
export const cleanPath = (path: string) => path.replace(/\\/g, "/").replace(/^\/+/, "").slice(0, 1000);

/** The first four bytes every ZIP with something in it starts with. */
export const isZip = (start: Uint8Array) => start[0] === 0x50 && start[1] === 0x4b && start[2] === 3 && start[3] === 4;

/** The files in a ZIP, without folders and what systems leave behind. Nothing is unpacked yet. */
export async function openZip(zip: Blob, name: string): Promise<ZipEntry[]> {
  const broken = () => new Error(`${name} couldn't be opened. It may be damaged, or have a password.`);
  const view = async (from: number, to: number) => new DataView(await zip.slice(from, to).arrayBuffer());
  // The list is at the end, before a comment of at most 64 KB.
  const tail = await view(Math.max(0, zip.size - 65_557), zip.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw broken();
  const count = tail.getUint16(end + 10, true);
  const listSize = tail.getUint32(end + 12, true);
  const listAt = tail.getUint32(end + 16, true);
  if (count === 0xffff || listAt === 0xffffffff || listAt + listSize > zip.size) throw new Error(`${name} is in a form Flawtrail can't open. Unpack it and choose what is in it instead.`);
  const list = await view(listAt, listAt + listSize);

  const out: ZipEntry[] = [];
  for (let i = 0, at = 0; i < count; i++) {
    if (at + 46 > list.byteLength || list.getUint32(at, true) !== 0x02014b50) throw broken();
    const flags = list.getUint16(at + 8, true);
    const method = list.getUint16(at + 10, true);
    const packed = list.getUint32(at + 20, true);
    const size = list.getUint32(at + 24, true);
    const nameLength = list.getUint16(at + 28, true);
    const next = at + 46 + nameLength + list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
    const start = list.getUint32(at + 42, true);
    if (next > list.byteLength) throw broken();
    const path = cleanPath(new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, nameLength)));
    at = next;
    if (path.endsWith("/") || JUNK.test(path)) continue;
    out.push({
      path,
      size,
      locked: (flags & 1) === 1,
      async read() {
        const head = await view(start, start + 30);
        if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50 || (method !== 0 && method !== 8)) throw broken();
        const dataAt = start + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const data = zip.slice(dataAt, dataAt + packed);
        const bytes = method === 0 ? new Uint8Array(await data.arrayBuffer()) : await inflate(data, size).catch(() => null);
        if (bytes?.length !== size) throw broken();
        return bytes;
      },
    });
  }
  return out;
}

/** Unpacks to exactly `size` bytes: a file that turns out larger is refused as soon as it does. */
async function inflate(data: Blob, size: number): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(size);
  let at = 0;
  const reader = data.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out.subarray(0, at);
    if (at + value.length > size) {
      await reader.cancel();
      throw new Error("larger than it says");
    }
    out.set(value, at);
    at += value.length;
  }
}
