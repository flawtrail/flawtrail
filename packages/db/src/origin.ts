/**
 * The address people open this installation at, for links that are read
 * somewhere else. It is always the configured one, never a request's Host
 * header. Null when it isn't set to a web address.
 */
export function publicOrigin(): string | null {
  const url = URL.parse(process.env.NUXT_PUBLIC_ORIGIN ?? "");
  return url && /^https?:$/.test(url.protocol) ? url.origin : null;
}
