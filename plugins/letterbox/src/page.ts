import type { Flawtrail } from "@flawtrail/plugin-kit";
import * as desk from "./desk.ts";
import { addressOf, type Publication, type Show } from "./desk.ts";
import { type Promises, promisesOf } from "./dates.ts";
import { inParts } from "./kept.ts";
import { type File, KEYS, timeOf } from "./protocol.ts";

// The page itself: what page.yaml says, as data, and the files beside it. It is
// kept here while somebody works on it, and signed and sent when they publish.
// The server knows the rules for what a page may say, so it checks each draft.

/** page.yaml as data. What isn't here has its usual value on the page. */
export type Page = Record<string, unknown>;
export interface Beside {
  name: string;
  type: string;
  size: number;
  parts: number;
  sha256: string;
}
interface Published {
  at: string;
  /** What it was made of, to know whether something changed since. */
  mark: string;
  /** The key that its form encrypts for. */
  encryption: string;
}

const TYPES: Record<string, string> = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif", ico: "image/x-icon", css: "text/css", woff2: "font/woff2" };
export const typeOf = (name: string): string | undefined => (/^[\w-][\w.-]{0,100}$/.test(name) ? TYPES[name.split(".").at(-1)!.toLowerCase()] : undefined);
/** Of all files together. They go in and out in parts, and one run can do only so many. */
export const MOST_BESIDE = 3 * 1024 * 1024;
const MOST_TEXT = 500_000;
/** Of base64, so a file of 3 bytes for every 4 of these. */
const FILE_PART = 60_000;

async function saveLong(f: Flawtrail, key: string, text: string): Promise<void> {
  const parts = inParts(text, 30_000);
  const before = (await f.storage.get<{ parts: number }>(key))?.parts ?? 0;
  await Promise.all(parts.map((p, i) => f.storage.set(`${key}:${i}`, p)));
  await f.storage.set(key, { parts: parts.length });
  for (let i = parts.length; i < before; i++) await f.storage.delete(`${key}:${i}`);
}
async function loadLong(f: Flawtrail, key: string): Promise<string | null> {
  const head = await f.storage.get<{ parts: number }>(key);
  if (!head) return null;
  const parts = await Promise.all(Array.from({ length: head.parts }, (_, i) => f.storage.get<string>(`${key}:${i}`)));
  return parts.every((p) => p !== null) ? parts.join("") : null;
}
const loadPage = async (f: Flawtrail, which: "draft" | "live") => {
  const text = await loadLong(f, `page:${which}`);
  return text === null ? null : (JSON.parse(text) as Page);
};
export const loadDraft = (f: Flawtrail) => loadPage(f, "draft");
export const lastPublished = async (f: Flawtrail) => (await f.storage.get<Published>("page:published"))?.at ?? null;
export const promises = async (f: Flawtrail): Promise<Promises> => promisesOf(await loadPage(f, "live"));
/** What people may test, as the published page says it. */
export const loadLive = (f: Flawtrail) => loadPage(f, "live");

/** Also takes away what turns text around, and what can't be stored. */
const clean = (v: unknown): unknown =>
  typeof v === "string" ? v.toWellFormed().replaceAll("\0", "") : Array.isArray(v) ? v.map(clean) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== null).map(([k, x]) => [k, clean(x)])) : v;
export async function saveDraft(f: Flawtrail, page: unknown): Promise<void> {
  if (!page || typeof page !== "object" || Array.isArray(page)) throw new Error("That isn't a page.");
  const text = JSON.stringify(clean(page));
  if (text.length > MOST_TEXT) throw new Error("The page is too long.");
  await saveLong(f, "page:draft", text);
}

export const besides = async (f: Flawtrail) => (await f.storage.get<Beside[]>("page:files")) ?? [];
const fileKey = (name: string, i: number) => `file:${name}:${i}`;
/** Only the parts of a file. `before` is what is there under its name. */
async function putFile(f: Flawtrail, name: string, data: string, size: number, before?: Beside): Promise<Beside> {
  const sha256 = f.sha256(data);
  const parts = Math.ceil(data.length / FILE_PART);
  if (before?.sha256 !== sha256) await Promise.all(Array.from({ length: parts }, (_, i) => f.storage.set(fileKey(name, i), data.slice(i * FILE_PART, (i + 1) * FILE_PART))));
  for (let i = parts; i < (before?.parts ?? 0); i++) await f.storage.delete(fileKey(name, i));
  return { name, type: typeOf(name)!, size, parts, sha256 };
}
const dropFile = async (f: Flawtrail, { name, parts }: Beside) => {
  for (let i = 0; i < parts; i++) await f.storage.delete(fileKey(name, i));
};
/** `data` is base64. */
export async function saveBeside(f: Flawtrail, name: string, data: string): Promise<Beside[]> {
  const type = typeOf(name);
  if (!type) throw new Error(`${name} can't be used on the page. Use a picture, a CSS file or a WOFF2 font, with a name of letters, numbers, dots and hyphens.`);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length % 4) throw new Error("The file didn't arrive whole. Try again.");
  const size = (data.length / 4) * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
  const all = await besides(f);
  const others = all.filter((x) => x.name !== name);
  if (others.length >= 18) throw new Error("A page can have 18 files.");
  if (others.reduce((sum, x) => sum + x.size, size) > MOST_BESIDE) throw new Error(`The files can be ${MOST_BESIDE / 1024 / 1024} MB in total. Make this one smaller, or remove another one.`);
  const now = [...others, await putFile(f, name, data, size, all.find((x) => x.name === name))];
  await f.storage.set("page:files", now);
  return now;
}
export async function dropBeside(f: Flawtrail, name: string): Promise<Beside[]> {
  const all = await besides(f);
  const file = all.find((x) => x.name === name);
  const now = all.filter((x) => x !== file);
  await f.storage.set("page:files", now);
  if (file) await dropFile(f, file);
  return now;
}
/** As base64. */
export async function readBeside(f: Flawtrail, { name, parts }: Beside): Promise<string> {
  return (await Promise.all(Array.from({ length: parts }, (_, i) => f.storage.get<string>(fileKey(name, i))))).join("");
}

/** Changes when the page or one of its files does. */
const markOf = (f: Flawtrail, page: Page, files: Beside[]) => f.sha256(JSON.stringify([page, files.map((x) => [x.name, x.sha256]).toSorted(([a], [b]) => (a! < b! ? -1 : 1))]));

async function publication(f: Flawtrail, page: Page): Promise<Publication> {
  const files = await Promise.all((await besides(f)).map(async (x): Promise<File> => ({ name: x.name, type: x.type, data: await f.bytes.from(await readBeside(f, x), "base64") })));
  // Written over several lines, because the server names the line where something is wrong.
  return { name: String(page.name ?? ""), page: JSON.stringify({ ...page, address: addressOf(f) }, null, 2), files };
}
async function ready(f: Flawtrail): Promise<{ page: Page; publication: Publication }> {
  const page = await loadDraft(f);
  if (!page) throw new Error("There is no page yet.");
  return { page, publication: await publication(f, page) };
}

export async function publishDraft(f: Flawtrail): Promise<string> {
  const { page, publication: p } = await ready(f);
  const at = await desk.publish(f, p);
  await saveLong(f, "page:live", JSON.stringify(page));
  await f.storage.set("page:published", { at, mark: markOf(f, page, await besides(f)), encryption: (await f.keys.public(KEYS)).encryption } satisfies Published);
  return at;
}
export const previewDraft = async (f: Flawtrail, show: Show) => desk.preview(f, (await ready(f)).publication, show);

export interface PageState {
  page: Page | null;
  files: Beside[];
  publishedAt: string | null;
  /** Something changed since. */
  changed: boolean;
  /** The published form encrypts for an older key. */
  oldKey: boolean;
}
export async function pageState(f: Flawtrail): Promise<PageState> {
  const [page, files, published] = await Promise.all([loadDraft(f), besides(f), f.storage.get<Published>("page:published")]);
  const mark = page && published ? markOf(f, page, files) : "";
  return { page, files, publishedAt: published?.at ?? null, changed: !!page && mark !== published?.mark, oldKey: !!published && published.encryption !== (await f.keys.public(KEYS)).encryption };
}

/** Takes a page.yaml that somebody has already. The page's server reads it, because it knows YAML and what a page may say. So it could also change it: what comes back is a draft, for somebody to look through. */
export async function readYaml(f: Flawtrail, yaml: string): Promise<Page> {
  if (yaml.length > MOST_TEXT) throw new Error("The page is too long.");
  const files = (await publication(f, {})).files;
  const said = JSON.parse(await desk.preview(f, { name: "", page: yaml, files }, { page: "data" })) as { page?: unknown };
  if (!said.page || typeof said.page !== "object" || Array.isArray(said.page)) throw new Error("The page's server didn't understand the file.");
  await saveDraft(f, said.page);
  return said.page as Page;
}
/** What Letterbox publishes is JSON, which it can read without anybody's help. */
function ownPage(text: string): Page | null {
  try {
    const page = JSON.parse(text) as unknown;
    if (!page || typeof page !== "object" || Array.isArray(page)) return null;
    const { address: _address, ...own } = page as Page;
    return own;
  } catch {
    return null;
  }
}
/**
 * Starts again from what is published. When somebody published it with the
 * command line tool, the server has to read it for us, so it is a draft that
 * they look through and publish from here.
 */
export async function takePublished(f: Flawtrail): Promise<"nothing" | "draft" | "published"> {
  const there = await desk.published(f);
  const yaml = there?.files.find((x) => x.name === "page.yaml");
  if (!there || !yaml) return "nothing";
  const last = await lastPublished(f);
  if (last && there.at < last) throw new Error(`The server has an older page than the one that was published last, from ${there.at.slice(0, 10)}. Nothing was changed here. Publish the page again.`);
  const text = await f.bytes.read(yaml.data);
  const own = ownPage(text);
  // Everything that can fail comes before the files here are replaced.
  const files: [name: string, data: string, size: number][] = [];
  for (const x of there.files) if (x !== yaml && typeOf(x.name)) files.push([x.name, await f.bytes.read(x.data, "base64"), x.data.size]);
  if (own) await saveDraft(f, own);
  else await readYaml(f, text);
  const before = await besides(f);
  const now: Beside[] = [];
  for (const [name, data, size] of files) now.push(await putFile(f, name, data, size, before.find((x) => x.name === name)));
  await f.storage.set("page:files", now);
  for (const x of before) if (!now.some((n) => n.name === x.name)) await dropFile(f, x);
  if (!own) return "draft";
  const page = (await loadDraft(f))!;
  await saveLong(f, "page:live", JSON.stringify(page));
  await f.storage.set("page:published", { at: there.at, mark: markOf(f, page, now), encryption: (await f.keys.public(KEYS)).encryption } satisfies Published);
  return "published";
}
