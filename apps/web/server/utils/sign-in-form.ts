import type { H3Event } from "h3";
import { text } from "@flawtrail/i18n";

// The forms on the way in work before the page has loaded its scripts: they
// post like any form and get a redirect instead of JSON, so neither a password
// nor a code ever ends up in a URL.

/** The fields of a plain form post, or null for a request from our own scripts. */
export async function plainForm(event: H3Event): Promise<Record<string, string> | null> {
  if (!(getRequestHeader(event, "content-type") ?? "").includes("application/x-www-form-urlencoded")) return null;
  return (await readBody<Record<string, string>>(event).catch(() => null)) ?? {};
}

/** Back to a page of the sign-in, saying what went wrong (composables/useSaid.ts reads it). */
export async function backTo(event: H3Event, page: string, e: unknown, fields: Record<string, string>, status = 303) {
  const message = (await saidIn(event, e)) || text(await languageOf(event), "errors.signIn.failed");
  setCookie(event, "flawtrail-said", message.slice(0, 300), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 });
  return sendRedirect(event, `${page}?${new URLSearchParams(fields)}`, status);
}
