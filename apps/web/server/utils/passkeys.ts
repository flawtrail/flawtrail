import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { H3Event } from "h3";
import { type AuthenticationResponseJSON, type RegistrationResponseJSON, verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import type { Passkey, Prisma } from "@flawtrail/db";
import { z } from "zod";

// Passkeys (WebAuthn). The browser signs a random challenge together with the
// site's address; the checks here decide whether that signature counts.

export const PASSKEYS_MAX = 10;
/**
 * EdDSA, ES256 and RS256, which every authenticator has one of. The library
 * would prefer post-quantum keys where Node supports them, but that support is
 * still experimental, and people would lose their passkeys if it went away.
 */
export const PASSKEY_ALGORITHMS = [-8, -7, -257];
export const CHALLENGE_TTL_MS = 5 * 60_000;
const COOKIE = "flawtrail-passkey";

// ── The site passkeys belong to ──

export interface PasskeySite {
  /** The host name passkeys are bound to. Changing it orphans every passkey. */
  rpId: string;
  /** The address the browser must have been on. */
  origin: string;
}

/**
 * The site, from the configured public origin. A client chooses its own Host
 * header, so the request's address counts only in development, on localhost.
 * Null when passkeys can't work: no origin, plain http, or an IP address.
 */
export function passkeySite(publicOrigin: string, requestUrl: URL | null): PasskeySite | null {
  let url = requestUrl;
  if (publicOrigin) {
    try {
      url = new URL(publicOrigin);
    } catch {
      return null;
    }
  } else if (url?.hostname !== "localhost") {
    return null;
  }
  if (!url || isIP(url.hostname.replace(/^\[|\]$/g, ""))) return null;
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "localhost")) return null;
  return { rpId: url.hostname, origin: url.origin };
}

export function currentPasskeySite(event: H3Event): PasskeySite | null {
  return passkeySite(useRuntimeConfig(event).public.origin, import.meta.dev ? getRequestURL(event) : null);
}

/** The site, unless an administrator turned passkeys off. */
export async function availablePasskeySite(event: H3Event): Promise<PasskeySite | null> {
  return (await orgSettings()).passkeyLogin ? currentPasskeySite(event) : null;
}

export async function requirePasskeySite(event: H3Event): Promise<PasskeySite> {
  if (!(await orgSettings()).passkeyLogin) throw createError({ statusCode: 403, statusMessage: "Passkeys are turned off. Sign in another way." });
  const site = currentPasskeySite(event);
  if (!site) {
    console.error("[passkeys] Passkeys are off: set NUXT_PUBLIC_ORIGIN to the app's public https:// address (a host name, not an IP address).");
    throw createError({ statusCode: 503, statusMessage: "Passkeys aren't set up. An administrator must set NUXT_PUBLIC_ORIGIN to the app's public https address." });
  }
  return site;
}

// ── Challenges ──

type Purpose = "register" | "sign_in";

/** Store a challenge and tie it to this browser with a cookie. */
export async function issueChallenge(event: H3Event, site: PasskeySite, c: { purpose: Purpose; challenge: string; userId?: string }): Promise<void> {
  const now = Date.now();
  prisma.passkeyChallenge.deleteMany({ where: { expiresAt: { lt: new Date(now) } } }).catch(() => {});
  const id = randomBytes(32).toString("base64url");
  await prisma.passkeyChallenge.create({ data: { ...c, id, expiresAt: new Date(now + CHALLENGE_TTL_MS) } });
  setCookie(event, COOKIE, id, { httpOnly: true, sameSite: "strict", secure: site.origin.startsWith("https:"), path: "/api", maxAge: CHALLENGE_TTL_MS / 1000 });
}

/**
 * This browser's challenge, or null when it is missing, used, expired, or was
 * issued for something or someone else. It is gone after this call either way.
 */
export async function takeChallenge(event: H3Event, purpose: Purpose, userId: string | null = null): Promise<string | null> {
  const id = getCookie(event, COOKIE);
  if (!id) return null;
  deleteCookie(event, COOKIE, { path: "/api" });
  const row = await prisma.passkeyChallenge.findUnique({ where: { id } });
  // Of several requests with the same challenge, only one deletes the row.
  const { count } = await prisma.passkeyChallenge.deleteMany({ where: { id } });
  if (!row || count !== 1) return null;
  return row.purpose === purpose && row.userId === userId && row.expiresAt.getTime() > Date.now() ? row.challenge : null;
}

// ── What the browser sends back ──

const base64url = (max: number) => z.string().min(1).max(max).regex(/^[A-Za-z0-9_-]+$/);
const credential = { id: base64url(1400), rawId: base64url(1400), type: z.literal("public-key") };

export const registrationResponse = z.object({
  ...credential,
  response: z.object({
    clientDataJSON: base64url(4000),
    attestationObject: base64url(20_000),
    transports: z.array(z.string().regex(/^[a-z-]{1,32}$/)).max(10).default([]),
  }),
});

export const authenticationResponse = z.object({
  ...credential,
  response: z.object({
    clientDataJSON: base64url(4000),
    authenticatorData: base64url(8000),
    signature: base64url(8000),
    userHandle: base64url(200).nullish(),
  }),
});

/** The new passkey to store, or null when the answer doesn't check out. */
export async function verifyNewPasskey(site: PasskeySite, challenge: string, r: z.infer<typeof registrationResponse>) {
  try {
    const { verified, registrationInfo: info } = await verifyRegistrationResponse({
      response: { ...r, clientExtensionResults: {} } as RegistrationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: site.origin,
      expectedRPID: site.rpId,
      requireUserVerification: true,
      supportedAlgorithmIDs: PASSKEY_ALGORITHMS,
    });
    if (!verified) return null;
    return {
      credentialId: info.credential.id,
      publicKey: info.credential.publicKey,
      counter: info.credential.counter,
      transports: r.response.transports,
      synced: info.credentialDeviceType === "multiDevice",
    };
  } catch {
    return null;
  }
}

/**
 * The passkey's new signature counter, or null when the sign-in doesn't check
 * out. The library refuses a counter that didn't grow, which points to a
 * copied key, unless both are zero: synced passkeys don't count.
 */
export async function verifyPasskeySignIn(site: PasskeySite, challenge: string, r: z.infer<typeof authenticationResponse>, passkey: Pick<Passkey, "credentialId" | "publicKey" | "counter" | "userId">): Promise<number | null> {
  // Nobody typed a username, so the passkey itself must say whose it is.
  if (Buffer.from(r.response.userHandle ?? "", "base64url").toString() !== passkey.userId) return null;
  try {
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response: { ...r, clientExtensionResults: {} } as AuthenticationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: site.origin,
      expectedRPID: site.rpId,
      requireUserVerification: true,
      credential: { id: passkey.credentialId, publicKey: new Uint8Array(passkey.publicKey), counter: Number(passkey.counter) },
    });
    return verified ? authenticationInfo.newCounter : null;
  } catch {
    return null;
  }
}

// ── A person's passkeys ──

/** Run with the person's row locked, so two requests can't both pass a check on how many passkeys there are. */
export function withPasskeysLocked<T>(userId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    return fn(tx);
  });
}

/** Whether they could still sign in without any passkey: a password the organisation accepts, or a linked sign-in that is switched on. */
export async function canSignInWithoutPasskey(userId: string): Promise<boolean> {
  const [user, org, providers] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true, identities: { select: { provider: true } } } }),
    orgSettings(),
    loadAuthProviders(),
  ]);
  const linked = new Set(user.identities.map((i) => i.provider));
  return (!!user.passwordHash && org.passwordLogin) || providers.some((p) => p.enabled && p.ready && linked.has(p.id));
}
