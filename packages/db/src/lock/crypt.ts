import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, randomInt, type KeyObject } from "node:crypto";
import { PASSPHRASE_GROUP, PASSPHRASE_GROUPS, PASSPHRASE_LETTERS, passphraseGroup, tidyPassphrase } from "@flawtrail/core";
import { newStretch, stretched, type Stretch } from "../password";
import { LockError } from "./error";

// The encryption of a locked engagement. Only Node's own primitives:
//
//   passphrase ──scrypt──▶ private key (X25519) ──▶ public key, which is all we keep
//   a random key for each file, in a box that only the private key opens:
//     X25519 with a key pair made for this file, HKDF-SHA256, AES-256-GCM
//   the file in segments of 1 MB, each AES-256-GCM. The nonce counts them and marks the
//     last one, so none can be left out, repeated, moved, or cut off at the end. What is
//     authenticated along with each is the hash of the beginning of the file.
//
//   marker 17 | version 1 | length of the rest 4 | the rest as JSON | segments …
//
// So the server can lock a file, and lock it again later, without anybody's passphrase, and
// can't open one. Nothing here may change for files that exist.

const MARKER = Buffer.from("flawtrail-locked\0", "latin1");
const VERSION = 1;
const SEGMENT = 1024 * 1024;
const TAG = 16;

/** The beginning of a file. Readable for everybody, and nothing in it can be changed. */
export interface Header {
  engagement: string;
  madeAt: string;
  stretch: Stretch;
  publicKey: string;
  /** The public half of the key pair made for this file. */
  once: string;
  /** The key of the file. */
  box: string;
  segment: number;
}

// ── The passphrase and its keys ──

export function newPassphrase(): string {
  return Array.from({ length: PASSPHRASE_GROUPS }, (_, at) => passphraseGroup(at, Array.from({ length: PASSPHRASE_GROUP - 1 }, () => randomInt(PASSPHRASE_LETTERS)))).join("-");
}

const raw = (key: KeyObject): Buffer => Buffer.from((key.export({ format: "jwk" }) as { x: string }).x, "base64url");
const publicOf = (bytes: string): KeyObject => createPublicKey({ key: { kty: "OKP", crv: "X25519", x: bytes }, format: "jwk" });
/** What comes before the 32 bytes of an X25519 private key (RFC 8410). */
const PKCS8 = Buffer.from("302e020100300506032b656e04220420", "hex");

export interface Keys {
  stretch: Stretch;
  publicKey: string;
  privateKey: KeyObject;
}
async function keysFrom(passphrase: string, stretch: Stretch): Promise<Keys> {
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8, await stretched(tidyPassphrase(passphrase), stretch)]), format: "der", type: "pkcs8" });
  return { stretch, privateKey, publicKey: raw(createPublicKey(privateKey)).toString("base64url") };
}
export const newKeys = (passphrase: string): Promise<Keys> => keysFrom(passphrase, newStretch());
/** The private key when this is the passphrase that belongs to a public key, or null. */
export async function rightKeys(passphrase: string, of: { stretch: Stretch; publicKey: string }): Promise<Keys | null> {
  const keys = await keysFrom(passphrase, of.stretch);
  // Both are public, so nobody learns anything from how long this takes.
  return keys.publicKey === of.publicKey ? keys : null;
}

const boxKey = (mine: KeyObject, theirs: string, h: Pick<Header, "engagement" | "publicKey" | "once">): Buffer =>
  Buffer.from(hkdfSync("sha256", diffieHellman({ privateKey: mine, publicKey: publicOf(theirs) }), Buffer.concat([Buffer.from(h.once, "base64url"), Buffer.from(h.publicKey, "base64url")]), `flawtrail locked engagement 1 ${h.engagement}`, 32));
/** The key of a box is used once, so its nonce can be all zeros. */
const ZERO = Buffer.alloc(12);

// ── A file ──

export interface NewFile {
  header: Buffer;
  key: Buffer;
}

export function newFile(o: { engagement: string; stretch: Stretch; publicKey: string; madeAt?: Date }): NewFile {
  const pair = generateKeyPairSync("x25519");
  const key = randomBytes(32);
  const h = { engagement: o.engagement, madeAt: (o.madeAt ?? new Date()).toISOString(), stretch: o.stretch, publicKey: o.publicKey, once: raw(pair.publicKey).toString("base64url"), segment: SEGMENT };
  const cipher = createCipheriv("aes-256-gcm", boxKey(pair.privateKey, o.publicKey, h), ZERO);
  const box = Buffer.concat([cipher.update(key), cipher.final(), cipher.getAuthTag()]).toString("base64url");
  const json = Buffer.from(JSON.stringify({ ...h, box } satisfies Header));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(json.length);
  return { key, header: Buffer.concat([MARKER, Buffer.of(VERSION), length, json]) };
}

const damaged = (cause?: unknown) => new LockError("The locked file is damaged or was changed, so it can't be opened. Ask your server administrator to look for it in a backup.", false, { cause });

/** What a header says, and how many bytes it takes. */
export function readHeader(start: Buffer): { header: Header; bytes: number } {
  const at = MARKER.length + 5;
  if (start.length < at || !start.subarray(0, MARKER.length).equals(MARKER)) throw damaged();
  if (start[MARKER.length] !== VERSION) throw new LockError("This was locked by a newer version of Flawtrail. Update Flawtrail first.");
  const bytes = at + start.readUInt32BE(at - 4);
  if (bytes > 64 * 1024 || start.length < bytes) throw damaged();
  return { header: JSON.parse(start.subarray(at, bytes).toString("utf8")) as Header, bytes };
}

/** Opens the box with the key of the file. Only with the private key from the passphrase. */
export function openBox(start: Buffer, keys: Keys): Buffer {
  const { header } = readHeader(start);
  const box = Buffer.from(header.box, "base64url");
  try {
    const d = createDecipheriv("aes-256-gcm", boxKey(keys.privateKey, header.once, header), ZERO, { authTagLength: TAG }).setAuthTag(box.subarray(box.length - TAG));
    return Buffer.concat([d.update(box.subarray(0, box.length - TAG)), d.final()]);
  } catch (e) {
    throw damaged(e);
  }
}

const nonce = (n: number, last: boolean): Buffer => {
  const b = Buffer.alloc(12);
  b.writeUIntBE(n, 5, 6);
  b[11] = last ? 1 : 0;
  return b;
};
const sha = (data: Buffer) => createHash("sha256").update(data).digest();

/** Pieces of exactly `size` bytes, and what is left at the end, which can be empty. */
async function* pieces(from: AsyncIterable<Buffer>, size: number): AsyncGenerator<{ data: Buffer; last: boolean }> {
  let waiting: Buffer[] = [];
  let length = 0;
  for await (const chunk of from) {
    waiting.push(chunk);
    length += chunk.length;
    if (length <= size) continue;
    let all = Buffer.concat(waiting);
    // Never the last one yet: that is only known when nothing comes after it.
    while (all.length > size) {
      yield { data: all.subarray(0, size), last: false };
      all = all.subarray(size);
    }
    waiting = [all];
    length = all.length;
  }
  yield { data: Buffer.concat(waiting), last: true };
}

/** The whole file, beginning included, from what is to be in it. */
export async function* encrypted(file: NewFile, from: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
  yield file.header;
  const about = sha(file.header);
  let n = 0;
  for await (const { data, last } of pieces(from, SEGMENT)) {
    const c = createCipheriv("aes-256-gcm", file.key, nonce(n++, last)).setAAD(about);
    yield Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
  }
}

/** What is in a file, or an error as soon as anything in it isn't what was written. The end of it included. */
export async function* decrypted(key: Buffer, from: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
  const chunks = from[Symbol.asyncIterator]();
  let start: Buffer = Buffer.alloc(0);
  let known: ReturnType<typeof readHeader> | null = null;
  while (!known) {
    const next = await chunks.next();
    if (next.done) throw damaged();
    start = Buffer.concat([start, next.value]);
    const at = MARKER.length + 5;
    if (start.length >= at && (start.length >= at + start.readUInt32BE(at - 4) || start[MARKER.length] !== VERSION || !start.subarray(0, MARKER.length).equals(MARKER))) known = readHeader(start);
    else if (start.length > 64 * 1024) throw damaged();
  }
  const { header, bytes } = known;
  if (!Number.isInteger(header.segment) || header.segment < 1 || header.segment > 16 * SEGMENT) throw damaged();
  const about = sha(start.subarray(0, bytes));
  const rest = start.subarray(bytes);
  async function* after(): AsyncGenerator<Buffer> {
    if (rest.length) yield rest;
    for (let next = await chunks.next(); !next.done; next = await chunks.next()) yield next.value;
  }
  let n = 0;
  for await (const { data, last } of pieces(after(), header.segment + TAG)) {
    if (data.length < TAG) throw damaged();
    try {
      const d = createDecipheriv("aes-256-gcm", key, nonce(n++, last), { authTagLength: TAG }).setAAD(about).setAuthTag(data.subarray(data.length - TAG));
      const plain = d.update(data.subarray(0, data.length - TAG));
      d.final();
      yield plain;
    } catch (e) {
      throw damaged(e);
    }
  }
}
