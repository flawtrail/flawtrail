// A plugin's own icon (icon.svg beside plugin.json). Flawtrail only ever shows it
// as a picture, <img src="data:…">, where a browser runs no scripts and loads
// nothing. It is still held to plain shapes: the file could end up somewhere
// that is less careful, and an icon needs no more.
//
// What isn't understood here is refused, so a browser can't read something
// into the file that this didn't see.

export const MAX_ICON_BYTES = 8 * 1024;
/** Things pointed at, by href or url(). Masks inside masks could otherwise keep a browser busy for minutes. */
const MOST_REFERENCES = 20;

const SVG = "http://www.w3.org/2000/svg";
const XLINK = "http://www.w3.org/1999/xlink";
const SHAPES = ["svg", "g", "defs", "symbol", "use", "title", "desc", "style", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "linearGradient", "radialGradient", "stop", "clipPath", "mask"];

/** Drawing programs begin with it. Another encoding would make other text of the same bytes. */
const DECLARATION = /^\ufeff?\s*<\?xml\s+version=["']1\.0["'](?:\s+encoding=["']utf-8["'])?(?:\s+standalone=["'](?:yes|no)["'])?\s*\?>/i;
/** An opening or closing tag, a comment, or text. No DOCTYPE, CDATA or instructions. */
const PART = /<(\/?)([A-Za-z][\w.:-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|<!--(?:(?!--)[^])*-->|([^<]+)/y;
const ATTRIBUTE = /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const REFERENCE = /url\(\s*(?:#[\w.-]+|"#[\w.-]+"|'#[\w.-]+')\s*\)/g;
/** What is left of a value once its references are out may not lead anywhere, nor hide that it does. */
const LEADS_AWAY = /url\(|\/\/|\\|\b(?:https?|ftp|file|data|blob|javascript):/i;

/** What is wrong with an icon, in words for whoever made the plugin, or null. */
export function iconProblem(svg: string): string | null {
  if (Buffer.byteLength(svg, "utf8") > MAX_ICON_BYTES) return `It is ${(Buffer.byteLength(svg, "utf8") / 1024).toFixed(1)} kB. An icon can be at most ${MAX_ICON_BYTES / 1024} kB.`;
  const text = svg.replace(DECLARATION, "").trim();
  if (/<!(?!--)/.test(text)) return "It has a DOCTYPE, ENTITY or CDATA. Take that out.";
  if (text.includes("&")) return "It has a character written as &…;. Write the character itself, or leave it out.";

  const open: string[] = [];
  let css = "";
  let pictures = 0;
  let references = 0;
  let last = 0;
  PART.lastIndex = 0;
  while (last < text.length) {
    const part = PART.exec(text);
    if (!part) return "It isn't SVG that Flawtrail can read.";
    const [, closes, name, attributes, closed, words] = part;
    if (words !== undefined) {
      if (open.at(-1) === "style") css += words;
      else if (!open.length && words.trim()) return "It isn't SVG that Flawtrail can read.";
    } else if (name) {
      if (closes) {
        if (attributes || closed || open.pop() !== name) return `Its <${name}> isn't closed where it should be.`;
      } else {
        if (!SHAPES.includes(name)) return `It has <${name}>. An icon can only have shapes and gradients: ${SHAPES.map((s) => `<${s}>`).join(", ")}.`;
        if (!open.length && (pictures++ || name !== "svg")) return "It has to be one <svg>, with everything inside it.";
        const found = readAttributes(name, attributes!, !open.length);
        if (typeof found === "string") return found;
        references += found.references;
        if (!closed) open.push(name);
        else if (!open.length) return "It is empty.";
      }
    }
    last = PART.lastIndex;
  }
  if (open.length) return `Its <${open.at(-1)}> isn't closed where it should be.`;
  if (references > MOST_REFERENCES) return `It points at its own parts ${references} times, with href or url(). ${MOST_REFERENCES} is the most.`;
  if (/@(?!media\b)/i.test(css)) return "Its <style> has an @ rule. Only @media is possible.";
  if (LEADS_AWAY.test(css)) return "Its <style> has url(), an address or a backslash. Put a gradient or mask on the shape itself.";
  return null;
}

/** How often one element points at another, or what is wrong with it. */
function readAttributes(element: string, written: string, root: boolean): { references: number } | string {
  const found = [...written.matchAll(ATTRIBUTE)].map((m) => [m[1]!, m[2] ?? m[3]!] as const);
  const attributes = new Map(found);
  if (attributes.size < found.length) return `Its <${element}> says the same thing twice.`;
  let references = 0;
  if (root) {
    if (attributes.get("xmlns") !== SVG) return `Its <svg> needs xmlns="${SVG}".`;
    const box = attributes.get("viewBox")?.trim().split(/[\s,]+/).map(Number) ?? [];
    if (box.length !== 4 || !(box[2]! > 0) || box[2] !== box[3]) return 'It isn\'t square. Its <svg> needs a viewBox such as "0 0 64 64".';
  }
  for (const [name, value] of attributes) {
    const own = name.split(":").at(-1)!.toLowerCase();
    if (name === "xmlns" || name.startsWith("xmlns:")) {
      if (value !== SVG && (name === "xmlns" || value !== XLINK)) return `Its <${element}> has ${name}="${value.slice(0, 60)}". Export it as plain SVG.`;
    } else if (/^on/.test(own)) return `Its <${element}> has ${name}. An icon can't do anything, so take that out.`;
    else if (own === "href") {
      if (!/^#[\w.-]+$/.test(value.trim())) return `Its <${element}> points outside the icon, at "${value.slice(0, 60)}". It can only point at its own parts, such as #a.`;
      references++;
    } else {
      references += value.match(REFERENCE)?.length ?? 0;
      if (own === "base" || LEADS_AWAY.test(value.replace(REFERENCE, ""))) return `The ${name} of its <${element}> points outside the icon. It can only point at its own parts, such as url(#a).`;
    }
  }
  return { references };
}

/** An icon for <img>, the only way Flawtrail shows one, or "" without one. */
export const iconSource = (svg: string | undefined) => (svg ? `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}` : "");
