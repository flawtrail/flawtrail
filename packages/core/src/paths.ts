const HERE = "http://here.invalid";

/**
 * Where to continue after signing in (`?next=`): a path in this app, never
 * another site. Read the way a browser reads it, which leaves out tabs and line
 * breaks and takes `\` for `/`.
 */
export function safePath(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/";
  try {
    const url = new URL(next, HERE);
    const path = url.pathname + url.search + url.hash;
    return url.origin === HERE && !path.startsWith("//") ? path : "/";
  } catch {
    return "/";
  }
}
