import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

// Password hashing with Node's scrypt. Shared by the seed script and the web
// server so both produce the same format:  scrypt$N$r$p$salt$hash  (base64url).

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;

function scrypt(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCb(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))));
}

/** How a password is stretched into a key. Written down next to what the key is for. */
export interface Stretch {
  salt: string;
  N: number;
  r: number;
  p: number;
}
export const newStretch = (): Stretch => ({ salt: randomBytes(16).toString("base64url"), N, r: R, p: P });
/** A key of 32 bytes, made the same way as the hash of a password. */
export const stretched = (password: string, s: Stretch): Promise<Buffer> => scrypt(password.normalize("NFKC"), Buffer.from(s.salt, "base64url"), 32, { N: s.N, r: s.r, p: s.p, maxmem: 64 * 1024 * 1024 });

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, KEYLEN, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return ["scrypt", N, R, P, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifyPassword(hash: string | null | undefined, password: string): Promise<boolean> {
  if (!hash) return false;
  const parts = hash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, keyB64] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(keyB64, "base64url");
  const key = await scrypt(password.normalize("NFKC"), Buffer.from(saltB64, "base64url"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** A hash to compare against when the user doesn't exist, so timing doesn't reveal it. */
let dummy: Promise<string> | null = null;
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword(randomBytes(12).toString("hex"));
  return dummy;
}

// Letters and digits nobody mixes up when typing them.
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";

/** Something random to read and type, about 5 bits a character: `groups` of `size`, with hyphens between. */
export function randomGroups(groups: number, size: number): string {
  const group = () => Array.from({ length: size }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  return Array.from({ length: groups }, group).join("-");
}
