import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { inflateSync } from "node:zlib";
import { parseOutboundUrl, requestOutbound } from "@flawtrail/db";

// Reads single files out of a git repository over https. It speaks just
// enough of git's protocol (version 2) to list the newest commit and fetch
// files by name. The repository is somebody's we don't know, so nothing of it
// is written to disk or run, there is no git program for it to trick, every
// size has a limit, and connections pass the same checks as other requests.

/** What is wrong with the repository, in words for the person who added it. */
export class GitError extends Error {}

const MAX_ANSWER = 30 * 1024 * 1024;
const MAX_UNPACKED = 80 * 1024 * 1024;
const MAX_ENTRIES = 200_000;
/** Servers send a pack in pieces of thousands of bytes. Empty ones cost four bytes there, and an object each here. */
const MAX_PACKETS = 100_000;
const MAX_DEPTH = 12;
const TOO_LARGE = "The repository is too large to read. Its author can put the plugin in a repository of its own.";
const BROKEN = "The server's answer can't be read.";
const NOT_FOUND = "There is no public git repository at that address.";

// ── Lines: four hex digits with the length, then the text ──

const line = (s: string) => `${(Buffer.byteLength(s) + 5).toString(16).padStart(4, "0")}${s}\n`;
const NEXT = "0001";
const END = "0000";

/** The lines of an answer; null where a part ends. */
function* packets(b: Buffer): Generator<Buffer | null> {
  for (let at = 0, n = 0; at < b.length; n++) {
    if (n === MAX_PACKETS) throw new GitError(BROKEN);
    const digits = b.toString("latin1", at, at + 4);
    const size = /^[0-9a-f]{4}$/i.test(digits) ? parseInt(digits, 16) : 3;
    if (size === 3 || at + size > b.length) throw new GitError(BROKEN);
    yield size < 4 ? null : b.subarray(at + 4, at + size);
    at += Math.max(size, 4);
  }
}
const lines = (b: Buffer) => [...packets(b)].flatMap((p) => (p ? [p.toString("utf8").trimEnd()] : []));

// ── The server ──

interface Remote {
  /** Where it answers. */
  at: string;
  /** Can leave the contents of files out of a commit. */
  filter: boolean;
}

const ask = (url: string, body: string | null) =>
  requestOutbound(url, {
    method: body === null ? "GET" : "POST",
    headers: { "user-agent": "git/2 (Flawtrail)", "git-protocol": "version=2", ...(body !== null && { "content-type": "application/x-git-upload-pack-request", accept: "application/x-git-upload-pack-result" }) },
    body,
    timeoutMs: 30_000,
    maxBytes: MAX_ANSWER,
    allowed: process.env.PLUGIN_ALLOWED_HOSTS ?? "",
    setting: "PLUGIN_ALLOWED_HOSTS",
  });

/** The address people recognise it by: without .git, a slash at the end or anything after a question mark. */
export function repositoryAddress(typed: string): string {
  const url = parseOutboundUrl(typed, process.env.PLUGIN_ALLOWED_HOSTS ?? "", "PLUGIN_ALLOWED_HOSTS");
  return `${url.origin}${url.pathname.replace(/\/+$/, "").replace(/\.git$/, "")}`;
}

const REFS = "/info/refs?service=git-upload-pack";

async function connect(address: string): Promise<Remote> {
  const tried = new Set<string>();
  const queue = [address, `${address}.git`];
  for (let at = queue.shift(); at && tried.size < 5; at = queue.shift()) {
    if (tried.has(at)) continue;
    tried.add(at);
    const r = await ask(`${at}${REFS}`, null);
    // Moved. The new address is checked like the first one.
    const moved = r.status >= 300 && r.status < 400 ? URL.parse(r.headers.location ?? "", at)?.href : undefined;
    if (moved?.endsWith(REFS)) queue.unshift(moved.slice(0, -REFS.length));
    if (r.status !== 200 || !r.headers["content-type"]?.startsWith("application/x-git-upload-pack-advertisement")) continue;
    const offered = lines(r.body);
    if (!offered.includes("version 2")) throw new GitError("That server runs a version of git that is too old (before 2.18).");
    if (offered.some((l) => l.startsWith("object-format=") && l !== "object-format=sha1")) throw new GitError("Flawtrail can't read repositories with SHA-256 names yet.");
    return { at, filter: offered.some((l) => l.startsWith("fetch=") && l.slice(6).split(" ").includes("filter")) };
  }
  throw new GitError(NOT_FOUND);
}

async function command(remote: Remote, name: string, args: string[]): Promise<Buffer> {
  const r = await ask(`${remote.at}/git-upload-pack`, `${line(`command=${name}`)}${NEXT}${args.map(line).join("")}${END}`);
  if (r.status !== 200) throw new GitError(`${new URL(remote.at).host} answered with status ${r.status}.`);
  return r.body;
}

async function newestCommit(remote: Remote): Promise<string> {
  const head = lines(await command(remote, "ls-refs", ["ref-prefix HEAD"])).find((l) => /^[0-9a-f]{40} HEAD\b/.test(l));
  if (!head) throw new GitError("The repository is empty.");
  return head.slice(0, 40);
}

/** Its own words, without anything that isn't text. */
const said = (b: Buffer | string) => new GitError(`The server says: ${b.toString().replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, 200)}`);

async function fetchObjects(remote: Remote, args: string[]): Promise<Map<string, GitObject>> {
  const pack: Buffer[] = [];
  let inPack = false;
  for (const p of packets(await command(remote, "fetch", ["ofs-delta", "no-progress", ...args, "done"]))) {
    if (!p) continue;
    if (inPack) {
      if (p[0] === 1) pack.push(p.subarray(1));
      else if (p[0] === 3) throw said(p.subarray(1));
    } else {
      const text = p.toString("utf8").trimEnd();
      if (text.startsWith("ERR ")) throw said(text.slice(4));
      inPack = text === "packfile";
    }
  }
  try {
    return await unpack(Buffer.concat(pack));
  } catch (e) {
    if (e instanceof GitError) throw e;
    throw new GitError(BROKEN);
  }
}

// ── What it sends: a pack of compressed objects, some only as a change to another ──

interface GitObject {
  type: string;
  data: Buffer;
}
const TYPES: Record<number, string> = { 1: "commit", 2: "tree", 3: "blob", 4: "tag" };
const OFFSET_DELTA = 6;
const NAMED_DELTA = 7;

const sha1 = (...parts: (Buffer | string)[]) => parts.reduce<ReturnType<typeof createHash>>((h, p) => h.update(p), createHash("sha1")).digest("hex");

/** Every object by its name, which is worked out here and not taken from the server. */
export async function unpack(pack: Buffer): Promise<Map<string, GitObject>> {
  const end = pack.length - 20;
  if (end < 12 || pack.toString("latin1", 0, 4) !== "PACK" || pack.readUInt32BE(4) !== 2 || sha1(pack.subarray(0, end)) !== pack.toString("hex", end)) throw new GitError(BROKEN);
  const count = pack.readUInt32BE(8);
  if (count > MAX_ENTRIES) throw new GitError(TOO_LARGE);

  let unpacked = 0;
  const room = (size: number) => {
    unpacked += size;
    if (!(unpacked <= MAX_UNPACKED)) throw new GitError(TOO_LARGE);
    return size;
  };
  const byName = new Map<string, GitObject>();
  const byPlace = new Map<number, GitObject>();
  const keep = (place: number, o: GitObject) => {
    byPlace.set(place, o);
    byName.set(sha1(`${o.type} ${o.data.length}\0`, o.data), o);
  };

  let waiting: { place: number; base: number | string; delta: Buffer }[] = [];
  let at = 12;
  for (let i = 0; i < count; i++) {
    // Other requests get their turn.
    if (i % 500 === 499) await setImmediate();
    const place = at;
    let byte = pack[at++]!;
    const type = (byte >> 4) & 7;
    let size = byte & 15;
    for (let unit = 16; byte & 128; unit *= 128) size += ((byte = pack[at++]!) & 127) * unit;
    let base: number | string = "";
    if (type === OFFSET_DELTA) {
      let back = (byte = pack[at++]!) & 127;
      while (byte & 128) back = (back + 1) * 128 + ((byte = pack[at++]!) & 127);
      base = place - back;
    } else if (type === NAMED_DELTA) {
      base = pack.toString("hex", at, (at += 20));
    } else if (!TYPES[type]) throw new GitError(BROKEN);
    const { buffer, engine } = inflateSync(pack.subarray(at, end), { info: true, maxOutputLength: Math.max(room(size), 1) }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
    if (buffer.length !== size) throw new GitError(BROKEN);
    at += engine.bytesWritten;
    if (base === "") keep(place, { type: TYPES[type]!, data: buffer });
    else waiting.push({ place, base, delta: buffer });
  }

  // A change can build on another change. Git makes chains of at most 50.
  for (let round = 0; waiting.length && round < 100; round++) {
    const left: typeof waiting = [];
    for (const w of waiting) {
      const base = typeof w.base === "number" ? byPlace.get(w.base) : byName.get(w.base);
      if (base) keep(w.place, { type: base.type, data: applyDelta(base.data, w.delta, room) });
      else left.push(w);
    }
    if (left.length === waiting.length) break;
    waiting = left;
    await setImmediate();
  }
  if (waiting.length) throw new GitError(BROKEN);
  return byName;
}

/** A delta is a list of "copy this piece of the base" and "add these bytes". */
function applyDelta(base: Buffer, delta: Buffer, room: (size: number) => number): Buffer {
  let at = 0;
  const number = () => {
    let n = 0;
    let byte = 128;
    for (let unit = 1; byte & 128; unit *= 128) n += ((byte = delta[at++]!) & 127) * unit;
    return n;
  };
  const bytes = (which: number, count: number) => {
    let n = 0;
    for (let i = 0; i < count; i++) if (which & (1 << i)) n += delta[at++]! * 256 ** i;
    return n;
  };
  if (number() !== base.length) throw new GitError(BROKEN);
  const out = Buffer.alloc(room(number()));
  let to = 0;
  while (at < delta.length) {
    const op = delta[at++]!;
    const copy = op >= 128;
    const from = copy ? bytes(op & 15, 4) : at;
    const size = copy ? bytes((op >> 4) & 7, 3) || 65536 : op;
    const source = copy ? base : delta;
    if (!size || from + size > source.length || to + size > out.length) throw new GitError(BROKEN);
    to += source.copy(out, to, from, from + size);
    if (!copy) at += size;
  }
  if (to !== out.length) throw new GitError(BROKEN);
  return out;
}

// ── Files ──

/** The plain files of a commit whose path `wanted` accepts. Links and other repositories inside it are skipped. */
export function listFiles(objects: ReadonlyMap<string, GitObject>, commit: string, wanted: (path: string) => boolean): { path: string; id: string }[] {
  const root = /^tree ([0-9a-f]{40})\n/.exec(objects.get(commit)?.data.toString("latin1", 0, 60) ?? "")?.[1];
  const found: { path: string; id: string }[] = [];
  // Counted by visits: folders can point at the same folder over and over, and a few bytes become billions of paths.
  let visits = 0;
  const walk = (tree: string | undefined, folder: string, depth: number) => {
    const data = tree && objects.get(tree)?.type === "tree" ? objects.get(tree)!.data : null;
    if (!data) throw new GitError(BROKEN);
    for (let at = 0; at < data.length; ) {
      if (++visits > MAX_ENTRIES) throw new GitError(TOO_LARGE);
      const space = data.indexOf(32, at);
      const nul = data.indexOf(0, space);
      if (space < 0 || nul < 0) throw new GitError(BROKEN);
      const mode = data.toString("latin1", at, space);
      const name = data.toString("utf8", space + 1, nul);
      const id = data.toString("hex", nul + 1, (at = nul + 21));
      const path = `${folder}${name}`;
      if (mode === "40000") {
        if (depth < MAX_DEPTH && !name.startsWith(".") && name !== "node_modules") walk(id, `${path}/`, depth + 1);
      } else if (mode.startsWith("100") && wanted(path)) found.push({ path, id });
    }
  };
  walk(root, "", 0);
  return found;
}

export interface RepositoryFile {
  path: string;
  /** Git's name for exactly this content. */
  id: string;
  data: Buffer;
}

async function readObjects(remote: Remote, ids: string[]): Promise<Map<string, Buffer>> {
  if (!ids.length) return new Map();
  const objects = await fetchObjects(remote, ids.map((id) => `want ${id}`));
  return new Map(
    ids.map((id) => {
      const o = objects.get(id);
      if (o?.type !== "blob") throw new GitError("The repository no longer has that file.");
      return [id, o.data];
    }),
  );
}

/** The files at the newest commit whose path `wanted` accepts, at most `most` of them. */
export async function readRepository(address: string, wanted: (path: string) => boolean, most: number): Promise<{ commit: string; files: RepositoryFile[] }> {
  const remote = await connect(address);
  const commit = await newestCommit(remote);
  const objects = await fetchObjects(remote, ["deepen 1", ...(remote.filter ? ["filter blob:none"] : []), `want ${commit}`]);
  const files = listFiles(objects, commit, wanted);
  if (files.length > most) throw new GitError(`The repository has ${files.length} plugin files. Flawtrail reads at most ${most}.`);
  const contents = await readObjects(remote, [...new Set(files.map((f) => f.id))]);
  return { commit, files: files.map((f) => ({ ...f, data: contents.get(f.id)! })) };
}

/** One file again, by git's name for its content. */
export async function readRepositoryFile(address: string, id: string): Promise<Buffer> {
  return (await readObjects(await connect(address), [id])).get(id)!;
}
