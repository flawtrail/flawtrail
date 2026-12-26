import { fromBase64, fromText, toText, type Bytes } from "./bytes.ts";
import { prettyJson } from "./decode.ts";

type Json = Record<string, unknown>;

export interface Jwt {
  header: Json;
  headerText: string;
  /** Empty when it isn't JSON, or is encrypted. */
  payload: Json;
  payloadText: string;
  signature: Bytes;
  /** What the signature is over. */
  signed: string;
  encrypted: boolean;
}

const MAX_LENGTH = 100_000;

/** One part as JSON, and as text to show. */
function part(name: string, text: string): { json: Json; text: string } {
  let bytes: Bytes;
  try {
    bytes = fromBase64(text, true);
  } catch (e) {
    throw new Error(`The ${name} can't be read. ${(e as Error).message}`);
  }
  const plain = toText(bytes);
  if (plain === null) throw new Error(`The ${name} can't be read. It isn't text.`);
  try {
    const json: unknown = JSON.parse(plain);
    return { json: json && typeof json === "object" ? (json as Json) : {}, text: prettyJson(plain) };
  } catch {
    if (name === "header") throw new Error("The header can't be read. It isn't JSON.");
    return { json: {}, text: plain };
  }
}

export function readJwt(input: string): Jwt {
  // People copy it with the header it came in, or with line breaks from a report.
  const token = input.replace(/^\s*(?:authorization:\s*)?bearer\s/i, "").replace(/\s/g, "");
  if (token.length > MAX_LENGTH) throw new Error("This is too long for a JWT.");
  const parts = token.split(".");
  if (parts.length !== 3 && parts.length !== 5) throw new Error("This isn't a JWT. A JWT has three parts with dots between them: header, payload and signature.");
  const header = part("header", parts[0]!);
  const base = { header: header.json, headerText: header.text, signed: `${parts[0]}.${parts[1]}` };
  if (parts.length === 5) return { ...base, payload: {}, payloadText: "", signature: new Uint8Array(), encrypted: true };
  const payload = part("payload", parts[1]!);
  let signature: Bytes;
  try {
    signature = fromBase64(parts[2]!, true);
  } catch (e) {
    throw new Error(`The signature can't be read. ${(e as Error).message}`);
  }
  return { ...base, payload: payload.json, payloadText: payload.text, signature, encrypted: false };
}

// ── Times ──

const UNITS = [["day", 86_400], ["hour", 3600], ["minute", 60], ["second", 1]] as const;
/** 90000 → "1 day". The largest unit is enough. */
function span(seconds: number): string {
  const [unit, size] = UNITS.find(([, s]) => seconds >= s) ?? UNITS[3];
  const n = Math.floor(seconds / size);
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

export interface Time {
  label: string;
  /** 2018-01-18 01:30:22 UTC, or why it can't be read. */
  value: string;
  tone?: "error" | "success";
}
/** Seconds since 1970, or null when it isn't a time. */
const seconds = (v: unknown) => (typeof v === "number" && Math.abs(v) < 8.64e12 ? v : null);

/** When it was issued, starts and ends. `now` in seconds. */
export function times({ payload }: Jwt, now: number): Time[] {
  const claims = [["iat", "Issued"], ["nbf", "Valid from"], ["exp", "Expires"]] as const;
  return claims
    .filter(([claim]) => claim in payload)
    .map(([claim, name]) => {
      const label = `${name} (${claim})`;
      const at = seconds(payload[claim]);
      if (at === null) return { label, value: "This isn't a time. It should be the seconds since 1970." };
      const when = at <= now ? `${span(now - at)} ago` : `in ${span(at - now)}`;
      const value = `${new Date(at * 1000).toISOString().slice(0, -5).replace("T", " ")} UTC, ${when}`;
      // Year 5138: somebody wrote milliseconds.
      if (at > 1e11) return { label, value: `${value}. This looks like milliseconds. It should be seconds.` };
      return claim === "exp" ? { label, value: `${value}. ${at <= now ? "It has expired." : "It is still valid."}`, tone: at <= now ? "error" : "success" } : { label, value };
    });
}

// ── What a tester looks at ──

export interface Warning {
  level: "Problem" | "Check" | "Note";
  text: string;
}
const DAY = 86_400;

export function warnings(jwt: Jwt): Warning[] {
  const { header, payload } = jwt;
  const all: Warning[] = [];
  const add = (level: Warning["level"], text: string) => all.push({ level, text });

  const alg = typeof header.alg === "string" ? header.alg : "";
  if (jwt.encrypted) add("Note", "This token is encrypted (JWE). Only its header can be read without the key.");
  else if (!alg) add("Problem", "The header doesn't say how the token is signed (no alg).");
  else if (/^none$/i.test(alg)) add("Problem", "The token isn't signed (alg none), so anyone can change it. Check whether the server accepts it.");
  else {
    if (!jwt.signature.length) add("Problem", "The signature is missing. Check whether the server accepts the token without it.");
    if (/^HS\d/i.test(alg)) add("Check", `${alg} signs with one shared secret. If it is short or a known word it can be guessed offline, with hashcat mode 16500, and then anyone can make tokens.`);
    if (/^(?:RS|PS|ES)\d|^EdDSA$/i.test(alg)) add("Check", `${alg} signs with a private key. Check that the server refuses a token that says HS256 and is signed with the public key as the secret (algorithm confusion).`);
  }
  if ("jku" in header || "x5u" in header) add("Check", `The header says where to get the key (${"jku" in header ? "jku" : "x5u"}). If the server follows any address, attackers can point it at their own key.`);
  if ("jwk" in header || "x5c" in header) add("Check", `The header brings its own key (${"jwk" in header ? "jwk" : "x5c"}). A server that trusts it accepts every token.`);
  if ("kid" in header) add("Check", "The header names a key (kid). If the server looks it up in a file or a database, try path traversal and SQL injection there.");
  if (jwt.encrypted) return all;

  const [from, until] = [seconds(payload.iat) ?? seconds(payload.nbf), seconds(payload.exp)];
  if (!("exp" in payload)) add("Check", "It never expires (no exp). Someone who steals it can use it until the key is changed.");
  else if (from !== null && until !== null && until - from > DAY) add("Check", `It is valid for ${span(until - from)}. That is long for a token that can't be taken back.`);
  if (!("aud" in payload)) add("Note", "It doesn't say whom it is for (no aud). Another service that trusts the same key may accept it too.");
  return all;
}

// ── Signature ──

const HASHES: Record<string, string> = { HS256: "SHA-256", HS384: "SHA-384", HS512: "SHA-512" };

/** Whether there is a signature that a shared secret makes. */
export const hasSecret = (jwt: Jwt): boolean => Object.hasOwn(HASHES, String(jwt.header.alg)) && jwt.signature.length > 0;

export async function checkSecret(jwt: Jwt, secret: Bytes): Promise<boolean> {
  // No key can be empty here. HMAC fills short keys up with zeros, so one zero is the same.
  const bytes = secret.length ? secret : new Uint8Array(1);
  const key = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: HASHES[String(jwt.header.alg)]! }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, jwt.signature, fromText(jwt.signed));
}
