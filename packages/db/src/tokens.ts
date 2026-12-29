import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Short-lived signed tokens shared by the web app and the PDF worker (print
// access). HMAC-SHA256 with a key derived from SECRETS_KEY.

let key: Buffer | null = null;

/** SECRETS_KEY as it was set. */
export function secretValue(): string {
  const raw = process.env.SECRETS_KEY || (process.env.NODE_ENV !== "production" ? process.env.NUXT_APP_SECRET : "");
  if (!raw || raw.length < 32) throw new Error("SECRETS_KEY must be set (32+ characters).");
  // The values in .env.example are public: anyone could sign with them.
  if (process.env.NODE_ENV === "production" && raw.startsWith("change-me")) throw new Error("SECRETS_KEY is still the example. Generate one: openssl rand -base64 32");
  return raw;
}

export function secretKey(): Buffer {
  // Every stored secret depends on this text, so it can't change.
  key ??= createHash("sha256").update(`flawtrail:${secretValue()}`).digest();
  return key;
}

/** What a print token opens: one engagement's report as it is printed, which is a version, the live report, or that with drafts. Or its customer letter. */
export const printSubject = (engagementId: string, o: { version?: number | null; drafts?: boolean; letter?: boolean }): string => `print:${engagementId}:${o.letter ? "letter" : o.version ? `v${o.version}` : o.drafts ? "drafts" : "live"}`;

/** The draft of a theme, as it was at that revision, with a made-up report. */
export const themePrintSubject = (themeId: string, revision: string): string => `print:theme-${themeId}:${revision}`;

/** The engagement a print token is for, or null. */
export const printedEngagement = (token: string | null | undefined): string | null => /^print:([^:]+):/.exec(verifyToken(token) ?? "")?.[1] ?? null;

export function signToken(payload: string, ttlMs: number): string {
  const exp = Date.now() + ttlMs;
  const body = `${Buffer.from(payload).toString("base64url")}.${exp}`;
  const sig = createHmac("sha256", secretKey()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [p, exp, sig] = parts as [string, string, string];
  const expected = createHmac("sha256", secretKey()).update(`${p}.${exp}`).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  if (Number(exp) < Date.now()) return null;
  return Buffer.from(p, "base64url").toString("utf8");
}
