const SAFE_HREF = /^(https?:|mailto:|tel:|#)/i;

/** Where a link in a report may lead. */
export function safeHref(href: unknown): string | undefined {
  const s = String(href ?? "").trim();
  return SAFE_HREF.test(s) ? s : undefined;
}

/**
 * Image sources: uploaded and inline images only. An image on another site
 * would tell that site who reads the report, and its address could carry
 * findings along (reports are also written by agents that read hostile input).
 */
export function safeImgSrc(src: unknown): string | undefined {
  // Browsers leave these out of an address, so what comes after them counts as if they weren't there.
  const s = String(src ?? "").replace(/[\t\n\r]/g, "").trim();
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/i.test(s)) return s;
  return /^\/(?![\\/])/.test(s) ? s : undefined;
}
