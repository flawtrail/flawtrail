import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// The codes authenticator apps show (RFC 6238): SHA-1, six digits and thirty
// seconds, because that is the one combination every app gets right.

const STEP_MS = 30_000;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** 160 random bits, as the 32 letters and digits an app wants. */
export function newTotpSecret(): string {
  return Array.from(randomBytes(32), (b) => BASE32[b & 31]).join("");
}

function keyOf(secret: string): Buffer {
  const bits = Array.from(secret, (c) => BASE32.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
}

/** Which thirty seconds since 1970 a moment is in. */
export const totpStep = (at = Date.now()) => Math.floor(at / STEP_MS);

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", keyOf(secret)).update(counter).digest();
  const number = mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, "0");
}

/** The time step a code belongs to, or null when it is wrong. Clocks may be one step apart. */
export function matchingStep(secret: string, code: string, at = Date.now()): number | null {
  if (!/^[0-9]{6}$/.test(code)) return null;
  const now = totpStep(at);
  let match: number | null = null;
  // Every step is compared, so the time it takes says nothing.
  for (const step of [now - 1, now, now + 1]) {
    if (timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code))) match = step;
  }
  return match;
}

/** What the QR code holds. Both names show in the app; a colon would split them in the wrong place. */
export function totpAddress(secret: string, app: string, account: string): string {
  const issuer = encodeURIComponent(app.replaceAll(":", " "));
  return `otpauth://totp/${issuer}:${encodeURIComponent(account)}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}
