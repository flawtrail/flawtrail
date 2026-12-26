import { safePath } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import type { H3Event } from "h3";
import type { SeenGroup } from "./groups";

// Sign-in providers: Microsoft Entra ID and any OpenID Connect issuer.
// Environment variables win over the Settings → Sign-in rows, so a
// deployment can pin its identity configuration outside the database.

export type ProviderId = "microsoft" | "oidc";

export interface ResolvedProvider {
  id: ProviderId;
  type: ProviderId;
  label: string;
  enabled: boolean;
  /** Has everything it needs to start a sign-in. */
  ready: boolean;
  clientId: string;
  clientSecret: string;
  tenant: string;
  issuer: string;
  scopes: string[];
  autoProvision: boolean;
  defaultRoleKey: string;
  allowedDomains: string[];
  /** Read which groups people are in when they sign in (utils/groups.ts). */
  groupSync: boolean;
  /** OIDC: the claim that lists them. */
  groupsClaim: string;
  fromEnv: boolean;
}

export async function loadAuthProviders(db: Prisma.TransactionClient = prisma): Promise<ResolvedProvider[]> {
  const rows = await db.authProvider.findMany();
  const cfg = useRuntimeConfig();
  const out: ResolvedProvider[] = [];
  for (const id of ["microsoft", "oidc"] as const) {
    const row = rows.find((r) => r.id === id);
    const env = id === "microsoft" ? cfg.oauth.microsoft : cfg.oauth.oidc;
    const fromEnv = !!env.clientId;
    const clientId = env.clientId || row?.clientId || "";
    const tenant = id === "microsoft" ? (cfg.oauth.microsoft.tenant || row?.tenant || "") : "";
    const oidcEnv = cfg.oauth.oidc as { issuer?: string; label?: string };
    const issuer = id === "oidc" ? (oidcEnv.issuer || row?.issuer || "") : "";
    // A secret from the environment goes to the service named beside it there. Otherwise whoever may
    // change Settings could have it sent to a server of their own.
    const clientSecret = (id === "microsoft" || oidcEnv.issuer ? env.clientSecret : "") || decryptSecretSafe(row?.clientSecret);
    const label = (id === "oidc" ? oidcEnv.label : "") || row?.label || (id === "microsoft" ? "Microsoft" : "Single sign-on");
    out.push({
      id,
      type: id,
      label,
      enabled: fromEnv || !!row?.enabled,
      ready: !!clientId && !!clientSecret && (id === "microsoft" ? !!tenant : !!issuer),
      clientId,
      clientSecret,
      tenant,
      issuer,
      scopes: (row?.scopes || "").split(/[\s,]+/).filter(Boolean),
      autoProvision: row?.autoProvision ?? false,
      defaultRoleKey: row?.defaultRoleKey ?? "viewer",
      allowedDomains: (row?.allowedDomains || "").split(/[\s,]+/).map((d) => d.toLowerCase()).filter(Boolean),
      // With an Entra application that is open to every tenant, another one could call its groups the same.
      groupSync: !!row?.groupSync && (id === "oidc" || microsoftEmailVerified(tenant)),
      groupsClaim: row?.groupsClaim || "groups",
      fromEnv,
    });
  }
  return out;
}

/** What a sign-in asks the service for: always enough to know who it is, and what the settings add. */
export const scopesOf = (p: Pick<ResolvedProvider, "id" | "scopes">) => [...new Set([...(p.id === "microsoft" ? ["User.Read"] : []), "openid", "email", "profile", ...p.scopes])];

function decryptSecretSafe(v: string | null | undefined): string {
  try {
    return decryptSecret(v);
  } catch {
    return "";
  }
}

export function oauthRedirectUrl(event: H3Event, id: ProviderId): string {
  const origin = useRuntimeConfig(event).public.origin;
  if (origin) return `${origin.replace(/\/+$/, "")}/api/auth/oauth/${id}`;
  const url = getRequestURL(event, { xForwardedHost: proxiesInFront() > 0, xForwardedProto: proxiesInFront() > 0 });
  return `${url.protocol}//${url.host}/api/auth/oauth/${id}`;
}

const MULTI_TENANT = new Set(["common", "organizations", "consumers"]);

export interface RemoteIdentity {
  sub: string;
  email: string | null;
  name: string | null;
  /** The provider vouches for the email (OIDC email_verified, or a pinned Entra tenant). */
  emailVerified: boolean;
  /** The groups they are in there; null when that wasn't read. */
  groups: SeenGroup[] | null;
}

/**
 * Match an external identity to a local user and sign them in.
 *   1. (provider, issuer, subject) — the stable key.
 *   2. a verified email, onto an account with no identity from this service yet.
 *   3. auto-provisioning (if allowed for the provider and the email domain).
 */
export async function completeExternalSignIn(event: H3Event, p: ResolvedProvider, remote: RemoteIdentity): Promise<void> {
  // Without it everyone from there would be the same person.
  if (!remote.sub) throw createError({ statusCode: 502, statusMessage: "The sign-in service didn't say who you are. Tell your administrator." });
  const email = remote.email?.toLowerCase() ?? null;
  // Microsoft's are unique in all of Microsoft.
  const key = identityKey(p, remote.sub);
  const identity = await prisma.oAuthIdentity.findUnique({ where: { provider_issuer_subject: key }, include: { user: true } });
  let user = identity?.user ?? null;

  if (!user && email && remote.emailVerified) {
    const byEmail = await prisma.user.findUnique({ where: { email }, include: { identities: true } });
    if (byEmail) {
      if (byEmail.identities.some((i) => i.provider === key.provider && i.issuer === key.issuer)) {
        throw createError({ statusCode: 403, statusMessage: "This account is already linked to a different sign-in. Ask an administrator." });
      }
      user = byEmail;
    }
  }

  if (!user) {
    const domain = email?.slice(email.lastIndexOf("@") + 1) ?? "";
    const domainOk = !p.allowedDomains.length || p.allowedDomains.includes(domain);
    if (!p.autoProvision || !email || !remote.emailVerified || !domainOk) {
      throw createError({ statusCode: 403, statusMessage: "There's no account for you yet. Ask an administrator to invite you." });
    }
    const role = (await prisma.role.findUnique({ where: { key: p.defaultRoleKey } })) ?? (await prisma.role.findUniqueOrThrow({ where: { key: "viewer" } }));
    user = await prisma.user.create({ data: { email, name: remote.name || email.split("@")[0]!, roleId: role.id } });
    await recordActivity(event, { actor: null, action: "created_user", entityType: "user", entityId: user.id, metadata: { via: p.id } });
  }
  if (!user.isActive) throw createError({ statusCode: 403, statusMessage: "This account is deactivated. Ask an administrator to turn it back on." });

  const seen = remote.groups ? { groups: remote.groups as object[], groupsAt: new Date() } : {};
  await prisma.oAuthIdentity.upsert({
    where: { provider_issuer_subject: key },
    create: { ...key, email, userId: user.id, ...seen },
    update: { lastUsedAt: new Date(), email, ...seen },
  });
  if (remote.groups) await syncGroups(event, p, user.id, remote.groups);
  await startUserSession(event, user.id, `sso:${p.id}`);
  await recordActivity(event, { actor: user.id, action: "signed_in", entityType: "user", entityId: user.id, metadata: { method: p.id } });
}

export function microsoftEmailVerified(tenant: string): boolean {
  const t = tenant.trim().toLowerCase();
  return !!t && !MULTI_TENANT.has(t);
}

/**
 * What an OpenID Connect service says about itself. Kept for ten minutes:
 * anybody can press the button, and each time would ask that service again.
 */
const services = new Map<string, { until: number; config: Promise<OidcService> }>();
interface OidcService {
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
}
export function oidcService(issuer: string): Promise<OidcService> {
  const url = `${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`;
  const known = services.get(url);
  if (known && known.until > Date.now()) return known.config;
  const config = $fetch<OidcService>(url, { timeout: 10_000, retry: 0 });
  services.clear();
  services.set(url, { until: Date.now() + 10 * 60_000, config });
  config.catch(() => services.delete(url));
  return config;
}

// Where somebody was going when they were asked to sign in. It waits in a cookie
// while they are at the provider, and counts only as a path in this app.
const NEXT = "flawtrail-next";
const NEXT_AT = "/api/auth/oauth";

/** On the way out to the provider. Coming back it changes nothing. */
export function rememberNext(event: H3Event) {
  const q = getQuery(event);
  if (q.code !== undefined || q.error !== undefined || q.state !== undefined) return;
  const next = safePath(q.next);
  // Browsers don't keep a cookie over 4 KB. Then they start on the first page.
  const value = Buffer.from(next).toString("base64url");
  if (next === "/" || value.length > 3800) return deleteCookie(event, NEXT, { path: NEXT_AT });
  setCookie(event, NEXT, value, { httpOnly: true, sameSite: "lax", secure: oauthRedirectUrl(event, "oidc").startsWith("https:"), path: NEXT_AT, maxAge: 15 * 60 });
}

function takeNext(event: H3Event): string {
  const value = getCookie(event, NEXT);
  if (value) deleteCookie(event, NEXT, { path: NEXT_AT });
  return safePath(Buffer.from(value ?? "", "base64url").toString("utf8"));
}

export const oauthDone = (event: H3Event) => sendRedirect(event, takeNext(event));

export async function oauthFailure(event: H3Event, message: string) {
  const next = takeNext(event);
  return backTo(event, "/login", { statusMessage: message }, next === "/" ? {} : { next }, 302);
}
