import type { Flawtrail } from "@flawtrail/plugin-kit";

/** Whether the "authorization" header of an incoming call has this secret, as the password of Basic or as a Bearer token. */
export async function hasSecret(headers: Record<string, string>, key: string, flawtrail: Flawtrail): Promise<boolean> {
  const [, way = "", given = ""] = /^(basic|bearer) +(\S+)$/i.exec(headers.authorization?.trim() ?? "") ?? [];
  const secret = way.toLowerCase() === "bearer" ? given : passwordIn(given);
  return !!secret && flawtrail.secrets.matches(key, secret);
}

function passwordIn(basic: string): string {
  const pair = atob(basic);
  const at = pair.indexOf(":");
  return at < 0 ? "" : pair.slice(at + 1);
}
