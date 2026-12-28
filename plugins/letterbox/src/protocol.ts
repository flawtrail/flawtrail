import type { Bytes, Flawtrail } from "@flawtrail/plugin-kit";

// What is inside a report and the messages after it, as docs/PROTOCOL.md in
// flawtrail/vdp describes it: a signature, then a letter and its files. The
// bytes stay with Flawtrail, and so do the keys.

/** The setting with the keys. */
export const KEYS = "keys";
export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const STEPS = ["read", "confirmed", "fixed", "closed"] as const;
export type Step = (typeof STEPS)[number];

/** `n` counts what one side has written. `seen` is the last one from the other side that whoever wrote it had read. */
interface Letter {
  id: string;
  n: number;
  seen: number;
  box: string;
  at: string;
}
export type Rating = { by: "unsure" } | { by: "word"; severity: Severity } | { by: "cvss"; vector: string };
export interface Report extends Letter {
  kind: "report";
  /** What replies are encrypted for, and who signs what comes after this. */
  reply: string;
  hand: string;
  language: string;
  title: string;
  where: string;
  how: string;
  bad: Rating;
  asked: { question: string; answer: string }[];
  name: string;
  email: string;
}
export interface Message extends Letter {
  kind: "message";
  from: string;
  text: string;
}
/** Whether to be thanked, and as whom. */
export interface Credit extends Letter {
  kind: "credit";
  name: string | null;
  link: string;
}
/** Where it is now. Only what changes is in it. */
export interface Change {
  step?: Step;
  reason?: string;
  score?: { severity: Severity; score?: number; vector?: string; why: string };
  next?: string;
  publish?: string;
}
export type State = Letter & Change & { kind: "state" };
export type Theirs = Report | Message | Credit;
export type Ours = Message | State;
export interface File {
  name: string;
  type: string;
  data: Bytes;
}

/** It can't be read, and never will be with these keys. In words for whoever looks after the reports. */
export class Unreadable extends Error {}
const broken = () => new Unreadable("It is damaged, or in a format that this version of Letterbox doesn't know.");
const forged = () => new Unreadable("The signature doesn't match. Somebody else wrote it, or it was changed on the way.");

// ── Reading what a stranger wrote ──

type Fields = Record<string, unknown>;
const fields = (v: unknown): Fields => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw broken();
  return v as Fields;
};
/** Without what can't be seen, or turns the text around it. Those also can't be stored. */
export const plain = (text: string) => text.toWellFormed().replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");
const text = (v: unknown, most: number): string => {
  if (typeof v !== "string" || v.length > most) throw broken();
  return plain(v);
};
const line = (v: unknown, most: number) => text(typeof v === "string" ? v.trim() : v, most).replace(/\s+/g, " ").trim();
const like = (v: unknown, pattern: RegExp): string => {
  if (typeof v !== "string" || !pattern.test(v)) throw broken();
  return v;
};
const count = (v: unknown, least: number): number => {
  if (!Number.isSafeInteger(v) || (v as number) < least) throw broken();
  return v as number;
};
const oneOf = <T extends string>(v: unknown, all: readonly T[]): T => {
  if (!all.includes(v as T)) throw broken();
  return v as T;
};
export const isBox = (v: unknown): v is string => typeof v === "string" && /^[0-9a-hjkmnp-tv-z]{16}$/.test(v);
export const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const TIME = /^20\d\d-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/;
/** A moment as JavaScript writes it, or "" when there is no such moment. */
export const timeOf = (v: unknown): string => (typeof v === "string" && TIME.test(v) && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : "");
/** Not the 30th of February. */
export const isDay = (v: unknown): v is string => typeof v === "string" && /^20\d\d-\d\d-\d\d$/.test(v) && timeOf(`${v}T00:00:00Z`).startsWith(v);
const RECIPIENT = /^age1pq1[02-9ac-hj-np-z]{1900,2000}$/;
const HAND = /^flawtrail1[02-9ac-hj-np-z]{58}$/;
const VECTOR = /^CVSS:(3\.1|4\.0)(\/[A-Z]{1,3}:[A-Za-z]{1,6})+$/;

function readRating(v: unknown): Rating {
  const bad = fields(v);
  if (bad.by === "word") return { by: "word", severity: oneOf(bad.severity, SEVERITIES) };
  if (bad.by === "cvss") return { by: "cvss", vector: like(text(bad.vector, 300), VECTOR) };
  return { by: oneOf(bad.by, ["unsure"]) };
}
function readTheirs(v: unknown): Theirs {
  const l = fields(v);
  const at = timeOf(l.at);
  if (l.v !== 1 || !isId(l.id) || !isBox(l.box) || !at) throw broken();
  const base = { id: l.id, n: count(l.n, 1), seen: count(l.seen, 0), box: l.box, at };
  if (l.kind === "message") return { ...base, kind: l.kind, from: line(l.from, 120), text: text(l.text, 100_000) };
  if (l.kind === "credit") return { ...base, kind: l.kind, name: l.name === null ? null : line(l.name, 120), link: l.link === "" ? "" : like(text(l.link, 300), /^https:\/\/[^\s"<>]+$/) };
  if (l.kind !== "report" || !Array.isArray(l.asked) || l.asked.length > 20) throw broken();
  const title = line(l.title, 300);
  if (!title) throw broken();
  return {
    ...base,
    kind: l.kind,
    reply: like(l.reply, RECIPIENT),
    hand: like(l.hand, HAND),
    language: line(l.language, 20),
    title,
    where: line(l.where, 500),
    how: text(l.how, 100_000),
    bad: readRating(l.bad),
    asked: l.asked.map(fields).map((a) => ({ question: line(a.question, 500), answer: text(a.answer, 5000) })),
    name: line(l.name, 120),
    email: l.email === "" ? "" : like(text(l.email, 200), /^[^\s@<>"]+@[^\s@<>"]+$/),
  };
}

/** A name to show and to save under: no folders, and nothing that a disk doesn't take. */
export function cleanName(name: string): string {
  const last = plain(name).split(/[/\\]/).at(-1)!.replace(/[\p{C}<>:"|?*]/gu, "").replace(/^[.\s]+|[.\s]+$/g, "");
  // The end stays, because it says what kind it is.
  return last.slice(-90).toWellFormed() || "file";
}

// ── Letters and their files, as bytes ──

const START = "FTVDP1\n";
const START_HEX = [...START].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
const MOST = { letter: 1024 * 1024, files: 20 };

export async function pack(f: Flawtrail, letter: unknown, files: File[]): Promise<Bytes> {
  if (files.length > MOST.files) throw new Error(`The limit is ${MOST.files} files.`);
  const head = await f.bytes.from(JSON.stringify({ letter, files: files.map((x) => ({ name: x.name, type: x.type, size: x.data.size })) }));
  if (head.size > MOST.letter) throw new Error("The text is too long.");
  return f.bytes.join([START, await f.bytes.from(head.size.toString(16).padStart(8, "0"), "hex"), head, ...files.map((x) => x.data)]);
}
export async function unpack(f: Flawtrail, data: Bytes): Promise<{ letter: unknown; files: File[] }> {
  const begin = START.length + 4;
  const hex = await f.bytes.read(data, "hex", 0, begin);
  const length = parseInt(hex.slice(-8), 16);
  let at = begin + length;
  if (hex.length !== 2 * begin || !hex.startsWith(START_HEX) || length > MOST.letter || at > data.size) throw broken();
  let head: Fields;
  try {
    head = fields(JSON.parse(await f.bytes.read(data, "text", begin, at)));
  } catch {
    throw broken();
  }
  if (!Array.isArray(head.files) || head.files.length > MOST.files) throw broken();
  const files: File[] = [];
  for (const x of head.files.map(fields)) {
    const size = count(x.size, 0);
    if (at + size > data.size) throw broken();
    files.push({ name: cleanName(text(x.name, 1000)), type: line(x.type, 200), data: await f.bytes.slice(data, at, (at += size)) });
  }
  if (at !== data.size) throw broken();
  return { letter: head.letter, files };
}

/** What a signature is for. It is signed too, so one for a reply is no good for a page. */
type Purpose = "page" | "desk" | "report" | "reply" | "answer";
const SIGNATURE = 64;
const front = (purpose: Purpose, about: string) => `flawtrail-vdp/1 ${purpose}\0${about}\0`;

export const signText = (f: Flawtrail, purpose: Purpose, about: string, content: string) => f.keys.sign(KEYS, front(purpose, about) + content);
/** The signature, and then what is signed. */
export async function signed(f: Flawtrail, purpose: Purpose, about: string, content: Bytes): Promise<Bytes> {
  const whole = await f.bytes.join([front(purpose, about), content]);
  const signature = await f.keys.sign(KEYS, whole);
  await f.bytes.drop(whole);
  return f.bytes.join([await f.bytes.from(signature, "hex"), content]);
}
/** Takes the signature off, and gives what it is on when `signer` made it. Else null. */
export async function opened(f: Flawtrail, all: Bytes, purpose: Purpose, about: string, signer: string): Promise<Bytes | null> {
  if (all.size < SIGNATURE) return null;
  const content = await f.bytes.slice(all, SIGNATURE);
  const whole = await f.bytes.join([front(purpose, about), content]);
  const good = await f.keys.verify(signer, whole, await f.bytes.read(all, "hex", 0, SIGNATURE));
  await f.bytes.drop(whole);
  return good ? content : null;
}

/** Encrypts a letter for whoever has this key. Whom it is for is signed too, so nobody can pass it on as if it were meant for them. */
export async function seal(f: Flawtrail, letter: Ours, files: File[], reply: string): Promise<Bytes> {
  const all = await signed(f, "answer", `${letter.box} ${reply}`, await pack(f, { v: 1, ...letter }, files));
  return f.keys.encrypt(reply, all);
}

/** Decrypts what somebody wrote, and checks who did. `hand` is known from their report, and isn't there yet for the report itself. */
export async function readLetter(f: Flawtrail, sealed: Bytes, box: string, hand: string | null): Promise<{ letter: Theirs; files: File[] }> {
  let all: { content: Bytes; recipient: string };
  try {
    all = await f.keys.decrypt(KEYS, sealed);
  } catch (e) {
    if ((e as { code?: string }).code !== "invalid") throw e;
    throw new Unreadable("It was encrypted for a key that Flawtrail doesn't have.");
  }
  await f.bytes.drop(sealed);
  if (all.content.size < SIGNATURE) throw broken();
  const content = await f.bytes.slice(all.content, SIGNATURE);
  try {
    const { letter: said, files } = await unpack(f, content);
    const letter = readTheirs(said);
    const signer = letter.kind === "report" ? letter.hand : hand;
    if (letter.box !== box || !signer || (hand && signer !== hand)) throw forged();
    const checked = await opened(f, all.content, letter.kind === "report" ? "report" : "reply", `${box} ${all.recipient}`, signer);
    if (!checked) throw forged();
    await f.bytes.drop(checked);
    return { letter, files };
  } finally {
    // The files are parts of it, and stay until they are dropped too.
    await f.bytes.drop(content);
    await f.bytes.drop(all.content);
  }
}
