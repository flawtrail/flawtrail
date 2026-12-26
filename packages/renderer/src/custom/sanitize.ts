// HTML-safety helpers for custom components: URL-attribute checks and a
// DOM-free entity decoder for the template parser.

// ---------------------------------------------------------------------------
// URL attributes

/** What a report may load by itself: uploads, parts of the page and pictures written out in place. */
export const LOCAL_URL = /^(?:\/api\/assets\/[\w-]+(?:\?[\w=&%.~+-]*)?|#[\w-]+|data:image\/[\s\S]*)$/i;

export const URL_ATTRS = new Set([
  "href", "src", "xlink:href", "action", "formaction", "poster", "background",
  "cite", "longdesc", "data", "srcset", "ping", "lowsrc", "dynsrc", "codebase",
  "manifest", "usemap", "icon", "profile", "classid", "archive",
]);

export function isUrlAttr(name: string): boolean {
  return URL_ATTRS.has(name.toLowerCase());
}

/** SVG attributes that hold CSS, where url(…) can load something. */
const PAINT_ATTRS = new Set(["fill", "stroke", "clip-path", "mask", "filter", "cursor", "marker", "marker-start", "marker-mid", "marker-end"]);

export function isPaintAttr(name: string): boolean {
  return PAINT_ATTRS.has(name.toLowerCase());
}

function urlProblemOne(raw: string, attr: string, tag: string): string | null {
  // Browsers ignore ASCII whitespace / control chars inside the scheme
  // ("java\tscript:"), so strip them before looking at it.
  // eslint-disable-next-line no-control-regex
  const v = raw.replace(/[\u0000-\u0020\u007f-\u009f\u00ad\u200b-\u200f\u2028\u2029\ufeff]/g, "").toLowerCase();
  const m = /^([a-z][a-z0-9+.-]*):/.exec(v);
  // Only links may lead elsewhere, and only when someone clicks them. What a
  // page loads by itself is an upload: an address on another site could carry
  // report content, and one here does things in the name of whoever is looking.
  const isLink = (attr === "href" || attr === "xlink:href") && tag === "a";
  if (!isLink && attr !== "cite") {
    if (m ? m[1] !== "data" : v && !LOCAL_URL.test(v)) return `${attr} can only load an uploaded image`;
  }
  if (!m) {
    // Encoded colon tricks ("javascript&#58;") are decoded by the parser
    // before we see them; anything else without a scheme is relative.
    return null;
  }
  const scheme = m[1];
  if (scheme === "http" || scheme === "https" || scheme === "mailto" || scheme === "tel") return null;
  if (scheme === "data" && attr === "src" && tag === "img" && v.startsWith("data:image/")) return null;
  return `"${scheme}:" URLs aren't allowed in ${attr}`;
}

/** Why a URL attribute value is unsafe, or null when it's fine. */
export function urlProblem(value: string, attr: string, tag: string): string | null {
  const a = attr.toLowerCase();
  if (a === "srcset") {
    for (const candidate of value.split(",")) {
      const p = urlProblemOne(candidate.trim().split(/\s+/)[0] ?? "", "src", tag.toLowerCase());
      if (p) return p;
    }
    return null;
  }
  return urlProblemOne(value, a, tag.toLowerCase());
}

// ---------------------------------------------------------------------------
// Entity decoding for @vue/compiler-dom's parser.
//
// The parser's BROWSER build decodes entities by assigning the raw text to
// `innerHTML` of a detached <div> — which instantiates elements, so a
// template like `<textarea><img src=x onerror=…></textarea>` or
// `{{ "&" + "<img src=x onerror=…>" }}` would execute script at *parse*
// time in the admin's browser. We always pass this pure-string decoder
// instead (also on the server, for identical output).

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", reg: "®",
  trade: "™", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“",
  rdquo: "”", laquo: "«", raquo: "»", bull: "•", middot: "·", deg: "°", times: "×",
  divide: "÷", euro: "€", pound: "£", yen: "¥", cent: "¢", sect: "§", para: "¶",
  shy: "\u00ad", larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", check: "✓",
  aelig: "æ", AElig: "Æ", oslash: "ø", Oslash: "Ø", aring: "å", Aring: "Å",
  auml: "ä", Auml: "Ä", ouml: "ö", Ouml: "Ö", uuml: "ü", Uuml: "Ü", eacute: "é", Eacute: "É",
  ge: "≥", le: "≤", ne: "≠", plusmn: "±", micro: "µ", frac12: "½", frac14: "¼", frac34: "¾",
  ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", zwj: "\u200d", zwnj: "\u200c",
};

export function decodeEntities(raw: string): string {
  return raw.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));/g, (m, dec, hex, name) => {
    if (dec || hex) {
      const cp = dec ? parseInt(dec, 10) : parseInt(hex, 16);
      if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return "\ufffd";
      return String.fromCodePoint(cp);
    }
    return Object.prototype.hasOwnProperty.call(NAMED, name) ? NAMED[name]! : m;
  });
}
