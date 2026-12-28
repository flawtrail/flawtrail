import type { Bytes, FetchResponse, Flawtrail } from "@flawtrail/plugin-kit";
import { type File, isBox, isId, KEYS, type Ours, opened, pack, seal, signed, signText, timeOf, unpack } from "./protocol.ts";

// The conversation with the server that the page runs on. Flawtrail asks, and
// the server answers: it never contacts Flawtrail. Every request is signed, and
// what comes back is checked, because the server may belong to somebody else by now.

/** The server said no. `status` is what it answered with. */
export class Refused extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
/** Nothing was changed there, and asking again would get the same answer. */
export const isFinal = (e: unknown): boolean => e instanceof Refused && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;

/** Where the page is, or "" while nobody has said so. */
export const addressOf = (f: Flawtrail): string => /^https?:\/\/[^/?#\s]+/i.exec(String(f.settings.address ?? ""))?.[0].toLowerCase() ?? "";

const SAID: Record<string, string> = {
  signature: "The page doesn't accept your key. Check that OWNER on the server is your public key, and that the clocks of both servers are right.",
  size: "This is too large for the page.",
};
async function ask(f: Flawtrail, method: "GET" | "PUT" | "POST" | "DELETE", path: string, body: Bytes | "" = "", as: "text" | "bytes" = "text"): Promise<FetchResponse> {
  const address = addressOf(f);
  const at = new Date().toISOString();
  const once = f.uuid().replaceAll("-", "").slice(0, 24);
  const hash = body ? body.sha256 : f.sha256("");
  const signature = await signText(f, "desk", `${address} ${method} /api/desk${path} ${at} ${once}`, hash);
  const large = as === "bytes" || (body && body.size > 1024 * 1024);
  // Whoever presses a button waits for it, and Flawtrail stops them after 30 seconds.
  const timeout = large ? 100 : f.person ? 10 : 20;
  const r = await f.fetch(`${address}/api/desk${path}`, { method, headers: { authorization: `Flawtrail ${at} ${once} ${hash} ${signature}`, "content-type": "application/octet-stream" }, ...(method === "GET" ? {} : { body }), as, timeout });
  if (r.ok) return r;
  let said: { error?: unknown; message?: unknown } = {};
  try {
    said = as === "text" ? (r.json<typeof said>() ?? {}) : r.bytes && r.bytes.size < 10_000 ? (JSON.parse(await f.bytes.read(r.bytes)) as typeof said) : {};
  } catch {
    // Something else than the page answered, such as a proxy.
  }
  const code = typeof said.error === "string" ? said.error : "";
  throw new Refused(r.status, code, SAID[code] ?? (typeof said.message === "string" && said.message ? said.message.slice(0, 1000) : `The page answered with ${r.status}.`));
}

/** A message that waits on the server. */
export interface Waiting {
  box: string;
  /** NE-2026-031. */
  number: string;
  id: string;
  /** When it arrived. */
  at: string;
  size: number;
  first: boolean;
}
export interface Status {
  version: string;
  key: string;
  /** When the page was published last. */
  published: string | null;
  waiting: Waiting[];
}
const NUMBER = /^[A-Z][A-Z0-9]{0,7}-\d{4}-\d{3,9}$/;
const isWaiting = (w: Partial<Waiting> | null): w is Waiting => !!w && isBox(w.box) && isId(w.id) && NUMBER.test(String(w.number)) && !!timeOf(w.at) && Number.isSafeInteger(w.size) && typeof w.first === "boolean";

export async function status(f: Flawtrail): Promise<Status> {
  const r = await ask(f, "GET", "/status");
  let s: Partial<Status> & { address?: unknown };
  try {
    s = r.json<typeof s>();
  } catch {
    s = {};
  }
  if (typeof s?.version !== "string" || !Array.isArray(s.waiting) || !s.waiting.every(isWaiting)) throw new Refused(502, "", "Something answers at this address, but it isn't the page.");
  return { version: s.version.slice(0, 40), key: String(s.key ?? ""), published: timeOf(s.published) || null, waiting: s.waiting.map((w) => ({ ...w, at: timeOf(w.at) })) };
}

/** One encrypted message. */
export async function download(f: Flawtrail, w: Waiting): Promise<Bytes> {
  const { bytes } = await ask(f, "GET", `/boxes/${w.box}/${w.id}`, "", "bytes");
  return bytes!;
}
const gone = (e: unknown) => {
  if (!(e instanceof Refused && e.status === 404)) throw e;
};
/** Says that it is safe in Flawtrail, so the server deletes it and the reporter sees that it arrived. */
export const received = (f: Flawtrail, w: Pick<Waiting, "box" | "id">) => ask(f, "DELETE", `/boxes/${w.box}/${w.id}`).then(() => undefined, gone);
/** Deletes the whole conversation there. The reporter's link then leads nowhere. */
export const remove = (f: Flawtrail, box: string) => ask(f, "DELETE", `/boxes/${box}`).then(() => undefined, gone);

export async function reply(f: Flawtrail, letter: Ours, files: File[], to: string): Promise<void> {
  try {
    await ask(f, "POST", `/boxes/${letter.box}`, await seal(f, letter, files, to));
  } catch (e) {
    if (e instanceof Refused && e.status === 404) throw new Refused(404, "missing", "The conversation is no longer on the page's server, so the reporter can't get replies any more.");
    throw e;
  }
}

// ── The page ──

/** What `age -R` reads as it is. The lines with # are comments to it, and one of them is our signature. */
export async function keyFile(f: Flawtrail, name: string): Promise<string> {
  const { encryption, made } = await f.keys.public(KEYS);
  const signature = await signText(f, "page", "key", `${made} ${encryption}`);
  return [`# Encrypt reports to ${name.replace(/\s+/g, " ")} with this key: age -R key.txt -o report.age report.txt`, `# made ${made}`, `# signed ${signature}`, encryption, ""].join("\n");
}

/** page.yaml, which can be JSON, and the files beside it. */
export interface Publication {
  name: string;
  page: string;
  files: File[];
}
export type Show = { page: "front" | "policy" | "report"; language: string } | { page: "data" };
const parcel = async (f: Flawtrail, { name, page, files }: Publication, at: string, show?: Show) =>
  pack(f, { v: 1, address: addressOf(f), at, key: await keyFile(f, name), ...(show && { show }) }, [{ name: "page.yaml", type: "text/yaml", data: await f.bytes.from(page) }, ...files]);

export async function publish(f: Flawtrail, p: Publication): Promise<string> {
  const at = new Date().toISOString();
  await ask(f, "PUT", "/page", await signed(f, "page", addressOf(f), await parcel(f, p, at)));
  return at;
}
/** A page before it is published, as one HTML document, or as the data in it. It goes without our signature: with one, the server could publish a draft. */
export async function preview(f: Flawtrail, p: Publication, show: Show): Promise<string> {
  try {
    return (await ask(f, "POST", "/preview", await parcel(f, p, new Date().toISOString(), show))).text;
  } catch (e) {
    // Before there were previews, it answered like this to everything it didn't know.
    if (e instanceof Refused && (e.status === 404 || e.status === 401)) throw new Refused(e.status, "old", "The page's server is too old to show a preview. Update it, and try again.");
    throw e;
  }
}
/** What was published last, when we signed it. Null when nothing was. */
export async function published(f: Flawtrail): Promise<{ at: string; files: File[] } | null> {
  let sent: Bytes;
  try {
    sent = (await ask(f, "GET", "/page", "", "bytes")).bytes!;
  } catch (e) {
    if (e instanceof Refused && e.status === 404) return null;
    throw e;
  }
  const { signing } = await f.keys.public(KEYS);
  const content = await opened(f, sent, "page", addressOf(f), signing);
  if (!content) throw new Refused(200, "forged", "The page on the server isn't signed with your key.");
  const { letter, files } = await unpack(f, content);
  return { at: timeOf((letter as { at?: unknown }).at), files };
}

/**
 * What is wrong with what visitors get, asked for as one of them. Somebody who
 * has taken over the server can still show us something else than the others,
 * but then they have to try. `last` is when we published last.
 */
export async function problems(f: Flawtrail, s: Status, last: string | null): Promise<string[]> {
  const get = async (path: string): Promise<string | null> => {
    const r = await f.fetch(addressOf(f) + path, { timeout: 20 }).catch(() => null);
    // The form is at a page for each language.
    const to = r?.status === 302 ? r.headers.location : undefined;
    return to && /^\/[a-z-]{2,10}\/report$/i.test(to) ? get(to) : r?.ok ? r.text : null;
  };
  const [key, form] = await Promise.all([get("/key.txt"), get("/report")]);
  const { encryption, signing } = await f.keys.public(KEYS);
  const other = (text: string) => (text.match(/age1pq1[02-9ac-hj-np-z]{1900,2000}/g) ?? []).some((k) => k !== encryption);
  return [
    ...(key !== null && (!key.includes(encryption) || other(key)) ? ["key.txt on the page has another public key than yours. Publish the page again. If it comes back, somebody else controls the server."] : []),
    ...(form?.includes("age1pq1") && (!form.includes(encryption) || !form.includes(signing) || other(form)) ? ["The form on the page encrypts reports for another key than yours. Publish the page again. If it comes back, somebody else controls the server."] : []),
    ...(last && (!s.published || s.published < last) ? ["The page is older than the one that was published last. Publish it again."] : []),
  ];
}
