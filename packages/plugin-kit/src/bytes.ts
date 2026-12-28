import { createHash } from "node:crypto";
import { setImmediate as pause } from "node:timers/promises";
import { z } from "zod";
import { heldBytes } from "./results.ts";

// Bytes that a plugin works with and never holds: a file, an encrypted report,
// an answer from another system. They stay with Flawtrail while the plugin
// runs, and the plugin gets something to call them by. So 20 MB take no room in
// the sandbox, and don't travel to the plugin host and back as text. Shared by
// Flawtrail and the test harness.

const MB = 1024 * 1024;
/** What one run can have at the same time. */
export const MAX_BYTES = 256 * MB;
/** One answer that a plugin fetches as bytes. */
export const MAX_FETCHED_BYTES = 64 * MB;
/** What all it holds in one run can come to. Each time something is held, all of it is read. */
const MAX_WORK = 32 * MAX_BYTES;
/** Characters that go in or out as text at once. */
export const MAX_BYTES_TEXT = 5 * MB;

/** A call that can't be answered, in words for whoever writes the plugin. The codes are the ones of FlawtrailError. */
export class CallError extends Error {
  readonly code: "invalid" | "limit" | "not_found";
  constructor(code: CallError["code"], message: string) {
    super(message);
    this.name = "CallError";
    this.code = code;
  }
}

/** Large things in pieces, with room in between for whatever else Flawtrail has to answer. */
export async function* inPieces(data: Uint8Array, size = 4 * MB): AsyncGenerator<Uint8Array> {
  for (let at = 0; at < data.length; at += size) {
    if (at) await pause();
    yield data.subarray(at, at + size);
  }
}

export { heldBytes };
/** Bytes, or text to use as UTF-8. */
export const contentInput = z.union([z.string().max(MAX_BYTES_TEXT), heldBytes]);
type Content = z.infer<typeof contentInput>;

const FORMS = ["text", "hex", "base64"] as const;
type Form = (typeof FORMS)[number];
const form = z.enum(FORMS).nullish().transform((v) => v ?? "text");
const at = z.int().min(0).nullish();

/** All bytes of one run. They go when it ends. */
export class RunBytes {
  #all = new Map<string, Uint8Array>();
  /** A part of something shares its memory, so that is counted once and until the last part is dropped. */
  #uses = new Map<ArrayBufferLike, number>();
  #used = 0;
  #work = 0;
  #next = 1;

  /** Whether this many more fit. To ask before they are made. */
  assertRoom(size: number): void {
    if (this.#used + size > MAX_BYTES) throw new CallError("limit", `A plugin can hold ${MAX_BYTES / MB} MB at the same time. Drop what you no longer need with flawtrail.bytes.drop().`);
  }
  /** What the plugin gets instead of them. */
  async hold(data: Uint8Array): Promise<{ bytes: string; size: number; sha256: string }> {
    const { buffer } = data;
    const uses = this.#uses.get(buffer) ?? 0;
    if (!uses) this.assertRoom(buffer.byteLength);
    if ((this.#work += data.length) > MAX_WORK) throw new CallError("limit", `A plugin can work with ${MAX_WORK / MB / 1024} GB of bytes in one run, counted each time.`);
    if (!uses) this.#used += buffer.byteLength;
    this.#uses.set(buffer, uses + 1);
    const bytes = `b${this.#next++}`;
    this.#all.set(bytes, data);
    const hash = createHash("sha256");
    for await (const piece of inPieces(data)) hash.update(piece);
    return { bytes, size: data.length, sha256: hash.digest("hex") };
  }
  get(given: Content): Uint8Array {
    if (typeof given === "string") return Buffer.from(given, "utf8");
    const data = this.#all.get(given.bytes);
    if (!data) throw new CallError("not_found", "Those bytes are gone: they were dropped, or belong to another run.");
    return data;
  }
  drop({ bytes }: { bytes: string }): void {
    const data = this.#all.get(bytes);
    if (!data) return;
    this.#all.delete(bytes);
    const left = this.#uses.get(data.buffer)! - 1;
    if (left) return void this.#uses.set(data.buffer, left);
    this.#uses.delete(data.buffer);
    this.#used -= data.buffer.byteLength;
  }
}

function fromText(text: string, as: Form): Uint8Array {
  if (as === "text") return Buffer.from(text, "utf8");
  // Buffer stops at the first character that doesn't belong, without a word.
  const right = as === "hex" ? text.length % 2 === 0 && /^[0-9a-f]*$/i.test(text) : text.length % 4 === 0 && /^[\w+/-]*={0,2}$/.test(text);
  if (!right) throw new CallError("invalid", `That isn't ${as}.`);
  return Buffer.from(text, as);
}

/** Answers to one group of calls: what they take, and what they do. */
export type SharedCalls<Scope> = Record<string, { input: z.ZodType; work: (s: Scope, args: never) => unknown }>;
const call = <S extends z.ZodType>(input: S, work: (s: RunBytes, args: z.infer<S>) => unknown) => ({ input, work });

export const BYTES_CALLS = {
  "bytes.from": call(z.tuple([z.string().max(MAX_BYTES_TEXT), form]), (all, [text, as]) => all.hold(fromText(text, as))),
  "bytes.join": call(z.tuple([z.array(contentInput).min(1).max(1_000)]), (all, [given]) => {
    const parts = given.map((p) => all.get(p));
    all.assertRoom(parts.reduce((n, p) => n + p.length, 0));
    return all.hold(Buffer.concat(parts));
  }),
  "bytes.slice": call(z.tuple([heldBytes, z.int().min(0), at]), (all, [b, from, to]) => all.hold(all.get(b).subarray(from, to ?? undefined))),
  "bytes.read": call(z.tuple([heldBytes, form, at, at]), (all, [b, as, from, to]) => {
    const data = all.get(b).subarray(from ?? 0, to ?? undefined);
    if (data.length * (as === "hex" ? 2 : as === "base64" ? 4 / 3 : 1) > MAX_BYTES_TEXT) throw new CallError("limit", `Read at most ${MAX_BYTES_TEXT / MB} million characters at a time.`);
    return Buffer.from(data.buffer, data.byteOffset, data.length).toString(as === "text" ? "utf8" : as);
  }),
  "bytes.drop": call(z.tuple([heldBytes]), (all, [b]) => all.drop(b)),
} satisfies SharedCalls<RunBytes>;
