import type { H3Event } from "h3";

/** The header that names a file, whatever is in the name: older programs get it without the letters they can't read. */
export const contentDisposition = (name: string, how: "attachment" | "inline" = "attachment") =>
  `${how}; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;

/**
 * A picture in a finding or a theme can have any address in the app, and the browser of whoever reads it
 * fetches it. What is noted in the activity log as taken by somebody has to be asked for by them.
 */
export function askedForByPerson(event: H3Event): void {
  const wanted = getHeader(event, "sec-fetch-dest");
  if (wanted && wanted !== "document" && wanted !== "empty") throw createError({ statusCode: 403, statusMessage: "This is a file to download. It can't be shown in a page." });
}
