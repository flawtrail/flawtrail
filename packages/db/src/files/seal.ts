import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { secretValue } from "../tokens";
import { AssetError } from "./error";

// How an uploaded file is stored, in a folder and in a bucket alike:
//
//   marker 7 | version 1 | key 8 | nonce 12 | ciphertext | tag 16
//
// AES-256-GCM with a key made from SECRETS_KEY for files alone. "key" tells
// which one it was, so another SECRETS_KEY isn't mistaken for a broken file.
// The path is authenticated too: one file can't be put in another's place.
// Backups are stored the same way, with a key of their own.
// Nothing here may change for files that exist, the texts in Use included.

export type Use = "uploaded files" | "backups";

const MARKER = Buffer.from("sealed\0", "latin1");
const VERSION = 1;
const NONCE_AT = MARKER.length + 1 + 8;
const DATA_AT = NONCE_AT + 12;
const TAG = 16;

/** So many bytes are enough for `sealedState`. */
export const HEAD_BYTES = NONCE_AT;

const made = new Map<Use, { from: string; key: Buffer; header: Buffer }>();

function keyFor(use: Use) {
  const from = secretValue();
  let keys = made.get(use);
  if (keys?.from !== from) {
    const derive = (what: string, bytes: number) => Buffer.from(hkdfSync("sha256", from, "", what, bytes));
    keys = { from, key: derive(use, 32), header: Buffer.concat([MARKER, Buffer.of(VERSION), derive(`${use}: which key`, 8)]) };
    made.set(use, keys);
  }
  return keys;
}

/** Tells the key for uploads from another one, without saying anything about it. */
export const uploadsKeyId = (): string => keyFor("uploaded files").header.subarray(MARKER.length + 1).toString("hex");

export const sha256 = (data: Buffer): string => createHash("sha256").update(data).digest("hex");

/** broken: not something that `seal` made. */
export type SealedState = "sealed" | "other-key" | "newer" | "broken";

export function sealedState(head: Buffer, use: Use = "uploaded files"): SealedState {
  if (!head.subarray(0, MARKER.length).equals(MARKER)) return "broken";
  if (head[MARKER.length] !== VERSION) return "newer";
  return head.subarray(0, NONCE_AT).equals(keyFor(use).header) ? "sealed" : "other-key";
}

export function seal(path: string, data: Buffer, use: Use = "uploaded files"): Buffer {
  const { key, header } = keyFor(use);
  const nonce = randomBytes(DATA_AT - NONCE_AT);
  const cipher = createCipheriv("aes-256-gcm", key, nonce).setAAD(Buffer.concat([header, Buffer.from(path)]));
  return Buffer.concat([header, nonce, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
}

/** The original content, or an error when it isn't exactly what was stored under this path. */
export function unseal(path: string, stored: Buffer, use: Use = "uploaded files"): Buffer {
  const state = sealedState(stored, use);
  if (state === "other-key") throw new AssetError(500, "This file was encrypted with another SECRETS_KEY, so it can't be read.");
  if (state === "newer") throw new AssetError(500, "This file was stored by a newer version, so it can't be read.");
  if (state === "broken") throw damaged();
  try {
    const { key, header } = keyFor(use);
    const decipher = createDecipheriv("aes-256-gcm", key, stored.subarray(NONCE_AT, DATA_AT), { authTagLength: TAG })
      .setAAD(Buffer.concat([header, Buffer.from(path)]))
      .setAuthTag(stored.subarray(stored.length - TAG));
    const data = decipher.update(stored.subarray(DATA_AT, stored.length - TAG));
    // Throws when anything was changed. Nothing is left to add: GCM keeps no block back.
    decipher.final();
    return data;
  } catch (e) {
    throw damaged(e);
  }
}

/** What an upload holds, or null when it can't be opened or isn't what its name says. */
export function opened(path: string, stored: Buffer): Buffer | null {
  try {
    const data = unseal(path, stored);
    return path.includes(`/${sha256(data)}.`) ? data : null;
  } catch (e) {
    if (e instanceof AssetError) return null;
    throw e;
  }
}

const damaged = (cause?: unknown) => new AssetError(500, "This file was damaged or changed in the storage, so it can't be shown.", { cause });
