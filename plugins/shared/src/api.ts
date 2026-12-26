import type { FetchOptions, Flawtrail } from "@flawtrail/plugin-kit";
import { line } from "./text.ts";

// Asking a bug bounty platform something. HackerOne and Bugcrowd both speak
// JSON:API and say what is wrong in the same way; what a person can do about
// it is said here.

export class PlatformError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const ASK = "An administrator checks this in Settings → Plugins.";

const reasons = (name: string): Record<number, string> => ({
  401: `${name} doesn't accept the token. ${ASK}`,
  403: `${name} doesn't let the token do this. Somebody who manages ${name} can give it the right.`,
  404: `${name} can't find this, or the token may not see it.`,
  429: `${name} is getting too many requests. Try again in a few minutes.`,
});

/** The programme's own name, also when people paste the address of its page. */
export const lastPart = (address: string) => address.replace(/[?#].*$/, "").split("/").filter(Boolean).at(-1) ?? "";

/** Calls to one platform, all signed in the same way. */
export function client(flawtrail: Flawtrail, name: string, base: string, { headers, auth }: Pick<FetchOptions, "headers" | "auth">) {
  return async function request<T>(path: string, o: { method?: "GET" | "POST" | "PATCH"; body?: unknown } = {}): Promise<T> {
    const answer = await flawtrail.fetch(base + path, { ...o, headers, auth, timeout: 12 });
    let json: unknown = null;
    try {
      json = answer.json();
    } catch {
      // Said below: nothing here can do without the answer.
    }
    if (!answer.ok) throw new PlatformError([reasons(name)[answer.status] ?? `${name} answered with status ${answer.status}.`, said(name, json)].filter(Boolean).join(" "), answer.status);
    if (!json || typeof json !== "object") throw new PlatformError(`${name} gave an answer that Flawtrail can't read. Try again later.`, answer.status);
    return json as T;
  };
}

/** null instead of an error when it isn't there. */
export const orNull = <T>(asked: Promise<T>): Promise<T | null> =>
  asked.catch((e) => {
    if (e instanceof PlatformError && e.status === 404) return null;
    throw e;
  });

/** The platform's own words about what is wrong. */
function said(name: string, json: unknown): string {
  const { errors } = (json ?? {}) as { errors?: { title?: string; detail?: string }[] };
  const words = Array.isArray(errors) ? line(errors.map((e) => e?.detail || e?.title || "").join(" "), 200) : "";
  return words && `${name} says: ${words}`;
}
