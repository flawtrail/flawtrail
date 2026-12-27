import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { FACE } from "../app/utils/pictures.ts";

// What the scripts that ask GitHub about people share. They run in GitHub Actions before
// the website is built, with nothing installed: only Node.js.

/** No network, no more requests this hour, or something is wrong at GitHub. */
export class NoAnswer extends Error {}

/** A login ends up in an address, so it is one that GitHub would give. */
export const LOGIN = /^[a-z\d][a-z\d_-]{0,38}$/i;

/** A name as somebody wrote it, on one line. Nothing if it is an email address. */
export function plainName(name: unknown) {
  if (typeof name !== "string" || /\S@\S/.test(name)) return undefined;
  const plain = name.replaceAll(/\s+/g, " ").replaceAll(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "").trim();
  return [...plain].slice(0, 60).join("") || undefined;
}

/** How many questions it took. */
export let asked = 0;
/** Nothing if this isn't ours to read. */
export async function ask<T>(path: string, body?: object): Promise<T | undefined> {
  asked++;
  const token = process.env.GITHUB_TOKEN;
  try {
    const res = await fetch(`https://api.github.com${path}`, {
      method: body ? "POST" : "GET",
      headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "website-build", ...(token && { authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 204) return [] as T;
    if (res.ok) return (await res.json()) as T;
    const spent = res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after");
    if ([401, 403, 404, 410, 451].includes(res.status) && !spent) return undefined;
    throw new NoAnswer(spent ? "no more requests for now" : `it said ${res.status}`);
  } catch (e) {
    throw e instanceof NoAnswer ? e : new NoAnswer((e as Error).message);
  }
}

/** What kind of picture it is, by how it starts, whatever it is called. */
export function kindOf(file: Buffer) {
  if (file.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return "png";
  if (file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (file.toString("latin1", 0, 4) === "RIFF" && file.toString("latin1", 8, 12) === "WEBP") return "webp";
}

interface Pictured { id: number; picture?: string }
/** Without a new picture, somebody keeps the old one. Without any, the page shows their initials. */
async function fetchPicture(person: Pictured, folder: URL) {
  try {
    const res = await fetch(`https://avatars.githubusercontent.com/u/${person.id}?v=4&s=${FACE}`, { signal: AbortSignal.timeout(10_000) });
    const file = Buffer.from(await res.arrayBuffer());
    const kind = kindOf(file);
    if (!res.ok || !kind || file.length > 400_000) throw new Error("not a picture");
    person.picture = `${person.id}.${kind}`;
    writeFileSync(new URL(person.picture, folder), file);
  } catch {
    if (person.picture && !existsSync(new URL(person.picture, folder))) delete person.picture;
  }
}
/** Everybody's picture, and none of those who aren't there any more. */
export async function fetchPictures(people: Pictured[], folder: URL) {
  mkdirSync(folder, { recursive: true });
  const waiting = [...people];
  await Promise.all(Array.from({ length: 8 }, async () => { for (let p = waiting.shift(); p; p = waiting.shift()) await fetchPicture(p, folder); }));
  for (const f of readdirSync(folder)) if (!people.some((p) => p.picture === f)) rmSync(new URL(f, folder));
}

/** Where GitHub Actions shows it beside the build, it is seen. */
export const say = (text: string) => console.warn(process.env.GITHUB_ACTIONS ? `::warning::${text}` : text);
