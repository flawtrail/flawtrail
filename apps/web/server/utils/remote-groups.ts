import type { SeenGroup } from "./groups";

// Which groups somebody is in at the service they sign in with. A service that
// says "none" takes them out of the groups it keeps; one that doesn't answer, or
// not completely, is null, and then everything stays as it is.

/** Nobody is in more, and part of a list would take them out of the rest. */
const MAX_GROUPS = 5000;
const MAX_ID = 200;
const GRAPH = "https://graph.microsoft.com/";
const FIRST = `${GRAPH}v1.0/me/transitiveMemberOf?$select=id,displayName&$top=999`;
const PAGES = 10;

interface GraphPage {
  value?: { "@odata.type"?: string; id?: string; displayName?: string | null }[];
  "@odata.nextLink"?: string;
}

/**
 * Microsoft: every group they are in, those inside other groups too. User.Read,
 * which signing in needs anyway, is enough for the IDs. The names come only when
 * the application may read them.
 */
export async function microsoftGroups(accessToken: string, get = (url: string) => $fetch<GraphPage>(url, { headers: { Authorization: `Bearer ${accessToken}` }, timeout: 10_000, retry: 0 })): Promise<SeenGroup[] | null> {
  const found: SeenGroup[] = [];
  let url: string | undefined = FIRST;
  try {
    for (let i = 0; url; i++) {
      // Their token goes to Microsoft and nowhere else.
      if (i === PAGES || !url.startsWith(GRAPH)) return null;
      const page: GraphPage = await get(url);
      for (const g of page.value ?? []) if (g.id && (g["@odata.type"] ?? "").toLowerCase() === "#microsoft.graph.group") found.push({ id: g.id.toLowerCase(), name: g.displayName ?? "" });
      url = page["@odata.nextLink"];
    }
  } catch (e) {
    console.error("[oauth:microsoft] couldn't read their groups:", (e as Error).message);
    return null;
  }
  return found.length > MAX_GROUPS ? null : found;
}

type Claims = Record<string, unknown>;

/**
 * OpenID Connect: a claim with a list, in what the service says about them or in
 * the ID token. `claim` is its name, or a path to it like realm_access.roles.
 */
export function claimedGroups(claim: string, userinfo: Claims, idToken?: string): SeenGroup[] | null {
  const token = claimsOf(idToken);
  // Fetched from the service itself a moment ago, so its signature adds nothing. But it has to be about the same person.
  const places = [userinfo, ...(token && token.sub === userinfo.sub ? [token] : [])];
  const found = places.map((c) => valueAt(c, claim)).find((v) => v !== undefined);
  // Too many for a token: some services then only say where to ask.
  if (found === undefined) return places.some((c) => c.hasgroups === true || c.hasgroups === "true" || valueAt((c._claim_names ?? {}) as Claims, claim) !== undefined) ? null : [];
  const list = Array.isArray(found) ? found : [found];
  const ids = new Set(list.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter((v) => v && v.length <= MAX_ID));
  return ids.size > MAX_GROUPS ? null : [...ids].map((id) => ({ id, name: "" }));
}

/** By its name, which can have dots or be an address, or else step by step. */
function valueAt(claims: Claims, path: string): unknown {
  if (Object.hasOwn(claims, path)) return claims[path] ?? undefined;
  let at: unknown = claims;
  for (const step of path.split(".")) {
    if (typeof at !== "object" || at === null || !Object.hasOwn(at, step)) return undefined;
    at = (at as Claims)[step];
  }
  return at ?? undefined;
}

function claimsOf(token: string | undefined): Claims | null {
  try {
    const claims: unknown = JSON.parse(Buffer.from(token!.split(".")[1]!, "base64url").toString("utf8"));
    return typeof claims === "object" && claims !== null && !Array.isArray(claims) ? (claims as Claims) : null;
  } catch {
    return null;
  }
}
