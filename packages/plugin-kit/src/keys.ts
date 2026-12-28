import { createPrivateKey, createPublicKey, randomBytes, sign, verify, type KeyObject } from "node:crypto";
import { ReadableStream as Pieces } from "node:stream/web";
import { promisify } from "node:util";
import { bech32 } from "@scure/base";
import { Decrypter, Encrypter, generateHybridIdentity, identityToRecipient } from "age-encryption";
import { z } from "zod";
import { CallError, contentInput, heldBytes, inPieces, type RunBytes, type SharedCalls } from "./bytes.ts";

// The keys of a setting of type "keys". Flawtrail makes them, keeps them and
// uses them for the plugin, which can encrypt, decrypt and sign with them and
// never gets to see them. Encryption is the age format with post-quantum keys
// (https://age-encryption.org), signatures are Ed25519. Shared by Flawtrail and
// the test harness.

const SIGNER = "flawtrail";
const SECRET = "flawtrail-secret-";
/** How many keys for encryption can be kept, the one in use among them. */
export const MAX_IDENTITIES = 50;
/** For how many keys at once something may be encrypted. Each has to be tried, and a stranger's file could name a thousand. */
const MAX_RECIPIENTS = 8;

export interface KeyRing {
  /** Signs: FLAWTRAIL-SECRET-1…. It stays when the other one is replaced, because it is what others know the plugin by. */
  secret: string;
  /** Decrypt: AGE-SECRET-KEY-PQ-1…. The newest first. The older ones decrypt what came before. */
  identities: { identity: string; made: string }[];
}
/** What anybody may know. */
export interface PublicKeys {
  /** `age1pq1…`: encrypts something that only this plugin can decrypt. */
  encryption: string;
  /** `flawtrail1…`: shows that something was signed by it. */
  signing: string;
  /** The day the key for encryption was made. */
  made: string;
}

const today = () => new Date().toISOString().slice(0, 10);

function decode(text: string, prefix: string): Uint8Array {
  let read;
  try {
    read = bech32.decodeToBytes(text.trim());
  } catch {
    throw new CallError("invalid", "The key is incomplete or misspelled.");
  }
  if (read.prefix.toLowerCase() !== prefix || read.bytes.length !== 32) throw new CallError("invalid", "That is a different kind of key.");
  return read.bytes;
}
// Node wants these keys with a few fixed bytes in front that say what they are.
const signingKey = (secret: string): KeyObject => createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), decode(secret, SECRET)]), format: "der", type: "pkcs8" });
const signerKey = (signer: string): KeyObject => createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), decode(signer, SIGNER)]), format: "der", type: "spki" });
const signerOf = (secret: string): string => bech32.encodeFromBytes(SIGNER, createPublicKey(signingKey(secret)).export({ format: "der", type: "spki" }).subarray(-32));

export async function makeKeys(): Promise<KeyRing> {
  return { secret: bech32.encodeFromBytes(SECRET, randomBytes(32)).toUpperCase(), identities: [{ identity: await generateHybridIdentity(), made: today() }] };
}
/** A new key for encryption. What was encrypted for the ones before can still be decrypted. */
export async function replaceKeys(ring: KeyRing): Promise<KeyRing> {
  if (ring.identities.length >= MAX_IDENTITIES) throw new CallError("limit", `There are already ${MAX_IDENTITIES} encryption keys, and a new one would push out the oldest.`);
  return { ...ring, identities: [{ identity: await generateHybridIdentity(), made: today() }, ...ring.identities] };
}
export async function publicKeys(ring: KeyRing): Promise<PublicKeys> {
  const { identity, made } = ring.identities[0]!;
  return { encryption: await identityToRecipient(identity), signing: signerOf(ring.secret), made };
}

/** A copy for safe keeping, as a file. */
export function writeKeyFile(name: string, { secret, identities: [now, ...older] }: KeyRing): string {
  const about = `Private keys of ${name} in Flawtrail. Whoever has this file can read what is encrypted for ${name}, and sign in its name. Keep it in a password manager.`;
  return `${JSON.stringify({ about, name, ...now, secret, ...(older.length && { older }) }, null, 2)}\n`;
}
const identity = z.string().trim().regex(/^AGE-SECRET-KEY-PQ-1[A-Z0-9]{20,2000}$/);
const day = z.iso.date();
const keyFile = z.object({ identity, secret: z.string().trim(), made: day.optional().catch(undefined), older: z.array(z.object({ identity, made: day })).max(MAX_IDENTITIES - 1).default([]) });
/** Reads such a copy, or the keys of a tool that writes the same words. */
export async function readKeyFile(text: string): Promise<KeyRing> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new CallError("invalid", "That isn't a key file.");
  }
  const read = keyFile.safeParse(json);
  if (!read.success) throw new CallError("invalid", "There are no keys in that file.");
  const { secret, made = today(), older } = read.data;
  const ring = { secret, identities: [{ identity: read.data.identity, made }, ...older] };
  try {
    await Promise.all([signerOf(secret), ...ring.identities.map((i) => identityToRecipient(i.identity))]);
  } catch {
    throw new CallError("invalid", "The keys in that file are incomplete or misspelled.");
  }
  return ring;
}

/** The first lines of such a file name each key it is for. They end with a line of their own. */
function recipientsIn(data: Uint8Array): number {
  const top = Buffer.from(data.buffer, data.byteOffset, Math.min(data.length, 64 * 1024));
  const end = top.indexOf("\n--- ");
  return end < 0 ? Infinity : top.toString("latin1", 0, end).split("\n-> ").length - 1;
}
/** Encrypts or decrypts in pieces, so that a large file doesn't keep everybody waiting. */
async function through(work: (from: ReadableStream<Uint8Array>) => Promise<ReadableStream<Uint8Array>>, data: Uint8Array): Promise<Buffer> {
  const done: Uint8Array[] = [];
  // The same streams as the browser's, only with a type of Node's own.
  const out = await work(Pieces.from(inPieces(data, 1024 * 1024)) as unknown as ReadableStream<Uint8Array>);
  for await (const piece of out as unknown as Pieces<Uint8Array>) done.push(piece);
  return Buffer.concat(done);
}

/** Tries each key, so it also says which one it was for. */
async function decrypt(ring: KeyRing, data: Uint8Array): Promise<{ content: Uint8Array; recipient: string }> {
  if (recipientsIn(data) <= MAX_RECIPIENTS)
    for (const { identity } of ring.identities) {
      const d = new Decrypter();
      d.addIdentity(identity);
      const content = await through((from) => d.decrypt(from), data).catch(() => null);
      if (content) return { content, recipient: await identityToRecipient(identity) };
    }
  throw new CallError("invalid", "These keys can't decrypt that, or it was changed.");
}
// With a callback Node does this beside everything else.
const signBeside = promisify<null, Uint8Array, KeyObject, Buffer>(sign);
const verifyBeside = promisify<null, Uint8Array, KeyObject, Uint8Array, boolean>(verify);

export interface KeysScope {
  bytes: RunBytes;
  /** The keys in this setting. Throws when the plugin has none by that name. */
  keys(setting: string): KeyRing | Promise<KeyRing>;
}
const call = <S extends z.ZodType>(input: S, work: (s: KeysScope, args: z.infer<S>) => unknown) => ({ input, work });
const setting = z.string().max(40);

export const KEYS_CALLS = {
  "keys.public": call(z.tuple([setting]), async (s, [name]) => publicKeys(await s.keys(name))),
  "keys.sign": call(z.tuple([setting, contentInput]), async (s, [name, content]) => (await signBeside(null, s.bytes.get(content), signingKey((await s.keys(name)).secret))).toString("hex")),
  "keys.verify": call(z.tuple([z.string().max(200), contentInput, z.string().max(200)]), (s, [signer, content, signature]) => {
    if (!/^[0-9a-f]{128}$/i.test(signature)) return false;
    let key;
    try {
      key = signerKey(signer);
    } catch {
      return false;
    }
    return verifyBeside(null, s.bytes.get(content), key, Buffer.from(signature, "hex"));
  }),
  "keys.encrypt": call(z.tuple([z.string().max(4_000), contentInput]), async (s, [recipient, content]) => {
    const e = new Encrypter();
    try {
      e.addRecipient(recipient);
    } catch {
      throw new CallError("invalid", "That isn't a public key of age.");
    }
    const data = s.bytes.get(content);
    s.bytes.assertRoom(data.length);
    return s.bytes.hold(await through((from) => e.encrypt(from), data));
  }),
  "keys.decrypt": call(z.tuple([setting, heldBytes]), async (s, [name, data]) => {
    const sealed = s.bytes.get(data);
    s.bytes.assertRoom(sealed.length);
    const { content, recipient } = await decrypt(await s.keys(name), sealed);
    return { content: await s.bytes.hold(content), recipient };
  }),
} satisfies SharedCalls<KeysScope>;
