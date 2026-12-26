import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Contributor, type Contributors, type Part, type Work, workOf } from "../app/utils/contributors.ts";
import { LEFT_OUT, REPOSITORIES } from "../site.ts";

// Everybody who helped, for /contributors: asks GitHub who they are, and writes them to
// contributors.json, with their pictures beside it in public/pictures/contributors. So the build
// needs no network, and whoever reads the page asks GitHub for nothing.
//
//   node scripts/contributors.ts                    GITHUB_TOKEN, if there is one, gives more
//                                                   requests, private repositories and names
//
// Without an answer everything stays as it is, and that is no error. GitHub Actions runs
// this before it builds the website, with nothing installed: only Node.js here.

const FILE = new URL("../contributors.json", import.meta.url);
const PICTURES = new URL("../public/pictures/contributors/", import.meta.url);
/** 100 in each. More of them only makes "helped with" more complete, and every one is a request. */
const PAGES = 10;

/** No network, no more requests this hour, or something is wrong at GitHub. */
export class NoAnswer extends Error {}

interface Account { id: number; node_id: string; login: string; type: string }
type Repository = { name: string; parts: Partial<Record<Part, string[]>> };
type Found = Pick<Contributor, "id" | "login"> & { node?: string; work: Work };

/** A login ends up in an address, so it is one that GitHub would give. */
const LOGIN = /^[a-z\d][a-z\d_-]{0,38}$/i;
export const isPerson = (a: Partial<Account> | null | undefined): a is Account =>
  !!a && Number.isSafeInteger(a.id) && a.id! > 0 && a.type === "User" && LOGIN.test(a.login ?? "") && !LEFT_OUT.includes(a.login!.toLowerCase());

/** A name as somebody wrote it, on one line. Nothing if it is an email address. */
export function plainName(name: unknown) {
  if (typeof name !== "string" || /\S@\S/.test(name)) return undefined;
  const plain = name.replaceAll(/\s+/g, " ").replaceAll(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "").trim();
  return [...plain].slice(0, 60).join("") || undefined;
}

let asked = 0;
/** Nothing if this isn't ours to read. */
async function ask<T>(path: string, body?: object): Promise<T | undefined> {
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

/** One page after the other, for as long as somebody wants more. */
async function* pages<T>(path: string) {
  for (let page = 1; page <= PAGES; page++) {
    const some = await ask<T[]>(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    if (!some) return;
    yield some;
    if (some.length < 100) return;
  }
}

/** Who did what in one repository. Nothing if it can't be read. */
async function workIn({ name, parts }: Repository, before: Contributor[]): Promise<Found[] | undefined> {
  const found = new Map<number, Found>();
  const of = (a: Pick<Contributor, "id" | "login"> & { node_id?: string }) => {
    if (!found.has(a.id)) found.set(a.id, { id: a.id, login: a.login, node: a.node_id, work: { commits: 0, bugs: 0, parts: [] } });
    return found.get(a.id)!;
  };

  let readable = false;
  for await (const some of pages<Account & { contributions: number }>(`/repos/${name}/contributors`)) {
    readable = true;
    for (const a of some) if (isPerson(a)) of(a).work.commits += a.contributions;
  }
  if (!readable) return undefined;
  const authors = [...found.values()];

  let bugs = false;
  for await (const some of pages<{ user: Account; state_reason: string | null; pull_request?: object }>(`/repos/${name}/issues?state=closed&labels=bug`)) {
    bugs = true;
    for (const i of some) if (!i.pull_request && i.state_reason === "completed" && isPerson(i.user)) of(i.user).work.bugs++;
  }
  if (!bugs) for (const p of before) if (p.work[name]?.bugs) of(p).work.bugs = p.work[name].bugs;

  // By the folders, not by the person: that is a few requests, however many people there are.
  for (const [part, folders] of Object.entries(parts) as [Part, string[]][])
    for (const folder of folders)
      for await (const some of pages<{ author: Partial<Account> | null }>(`/repos/${name}/commits?path=${folder}`)) {
        const here = new Set(some.map((c) => c.author?.id));
        for (const p of authors) if (here.has(p.id) && !p.work.parts.includes(part)) p.work.parts.push(part);
        if (authors.every((p) => p.work.parts.includes(part))) break;
      }
  return [...found.values()];
}

/** The same person from every repository, once. A repository that couldn't be read is as it was before. */
export function addUp(found: Record<string, Found[] | undefined>, before: Contributor[]): Contributor[] {
  const people = new Map<number, Contributor>();
  for (const [name, some] of Object.entries(found))
    for (const { id, login, work } of some ?? before.filter((p) => p.work[name] && isPerson({ ...p, type: "User" })).map((p) => ({ ...p, work: p.work[name]! }))) {
      const known = people.get(id) ?? before.find((p) => p.id === id);
      const { name: called, picture } = known ?? {};
      people.set(id, { id, login: some ? login : (people.get(id)?.login ?? login), ...(called && { name: called }), ...(picture && { picture }), work: { ...people.get(id)?.work, [name]: work } });
    }
  const sum = new Map([...people.values()].map((p) => [p, workOf(p)]));
  return [...sum]
    .filter(([, w]) => w.commits + w.bugs > 0)
    .sort(([a, x], [b, y]) => y.commits - x.commits || y.bugs - x.bugs || a.login.localeCompare(b.login, "en"))
    .map(([p]) => p);
}

/** Their names, a hundred in one request. GitHub answers that only with a token. */
async function nameThem(people: Contributor[], nodes: Map<number, string>) {
  const ids = people.flatMap((p) => nodes.get(p.id) ?? []);
  for (let i = 0; process.env.GITHUB_TOKEN && i < ids.length; i += 100) {
    const query = "query($ids: [ID!]!) { nodes(ids: $ids) { ... on User { databaseId name } } }";
    const answer = await ask<{ data?: { nodes?: ({ databaseId?: number; name?: string | null } | null)[] } }>("/graphql", { query, variables: { ids: ids.slice(i, i + 100) } });
    for (const n of answer?.data?.nodes ?? []) {
      const person = people.find((p) => p.id === n?.databaseId);
      if (!person) continue;
      const name = plainName(n!.name);
      if (name && name !== person.login) person.name = name;
      else delete person.name;
    }
  }
}

/** Everybody, as GitHub knows them now. */
export async function readPeople(repositories: Repository[], before: Contributor[]): Promise<Contributor[]> {
  const found: Record<string, Found[] | undefined> = {};
  for (const r of repositories) {
    found[r.name] = await workIn(r, before);
    if (!found[r.name]) say(`${r.name} can't be read from here. What contributors.json says of it stays.`);
  }
  const people = addUp(found, before);
  if (!people.length || !Object.values(found).some(Boolean)) throw new NoAnswer("no repository could be read");
  await nameThem(people, new Map(Object.values(found).flatMap((some) => (some ?? []).flatMap((p) => (p.node ? [[p.id, p.node] as const] : [])))));
  return people;
}

/** What kind of picture it is, by how it starts, whatever it is called. */
export function kindOf(file: Buffer) {
  if (file.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return "png";
  if (file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (file.toString("latin1", 0, 4) === "RIFF" && file.toString("latin1", 8, 12) === "WEBP") return "webp";
}

/** Without a new picture, somebody keeps the old one. Without any, the page shows their initials. */
async function fetchPicture(person: Contributor) {
  try {
    const res = await fetch(`https://avatars.githubusercontent.com/u/${person.id}?v=4&s=128`, { signal: AbortSignal.timeout(10_000) });
    const file = Buffer.from(await res.arrayBuffer());
    const kind = kindOf(file);
    if (!res.ok || !kind || file.length > 100_000) throw new Error("not a picture");
    person.picture = `${person.id}.${kind}`;
    writeFileSync(new URL(person.picture, PICTURES), file);
  } catch {
    if (person.picture && !existsSync(new URL(person.picture, PICTURES))) delete person.picture;
  }
}

/** Where GitHub Actions shows it beside the build, it is seen. */
const say = (text: string) => console.warn(process.env.GITHUB_ACTIONS ? `::warning::${text}` : text);

if (import.meta.main) {
  const before = JSON.parse(readFileSync(FILE, "utf8")) as Contributors;
  try {
    const people = await readPeople(REPOSITORIES, before.people);
    mkdirSync(PICTURES, { recursive: true });
    const waiting = [...people];
    await Promise.all(Array.from({ length: 8 }, async () => { for (let p = waiting.shift(); p; p = waiting.shift()) await fetchPicture(p); }));
    for (const f of readdirSync(PICTURES)) if (!people.some((p) => p.picture === f)) rmSync(new URL(f, PICTURES));
    const now: Contributors = { read: new Date().toISOString().slice(0, 10), people: people.map(({ id, login, name, picture, work }) => ({ id, login, name, picture, work })) };
    writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`);
    console.log(`${people.length} ${people.length === 1 ? "person" : "people"} in ${fileURLToPath(FILE)}, after ${asked} questions to GitHub.`);
  } catch (e) {
    if (!(e instanceof NoAnswer)) throw e;
    say(`GitHub didn't say who helped (${e.message}). contributors.json stays as it is, with ${before.people.length} in it from ${before.read}.`);
  }
}
