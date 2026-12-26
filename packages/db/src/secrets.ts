import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { secretKey } from "./tokens";

// AES-256-GCM for secrets stored in the database (OAuth client secrets, AI
// keys, webhook signing secrets), with the key derived from SECRETS_KEY.
//
// Stored format: enc:v1:<base64url(nonce | ciphertext | tag)>

const PREFIX = "enc:v1:";
export function encryptSecret(plain: string): string {
  if (!plain) return "";
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), nonce);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([nonce, ct, cipher.getAuthTag()]).toString("base64url");
}

export function decryptSecret(stored: string | null | undefined): string {
  if (!stored) return "";
  if (!stored.startsWith(PREFIX)) throw new Error("A stored secret isn't encrypted.");
  const blob = Buffer.from(stored.slice(PREFIX.length), "base64url");
  const decipher = createDecipheriv("aes-256-gcm", secretKey(), blob.subarray(0, 12));
  decipher.setAuthTag(blob.subarray(blob.length - 16));
  return Buffer.concat([decipher.update(blob.subarray(12, blob.length - 16)), decipher.final()]).toString("utf8");
}
