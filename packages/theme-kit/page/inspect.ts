import type { Finding, FontUse, InkedText, Inspection, Inspector } from "../src/finding";

// Looks at laid out pages the way a careful reader would, and says what is wrong with
// them. Everything is measured where it really stands: a template can be right and the
// page still wrong.

const PAGES = ".sk-print .sk-paged > .sk-page";
/** More than rounding, in pixels. */
const SLACK = 2;
const MM = 96 / 25.4;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const boxOf = (r: Box): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
const within = (a: Box, b: Box): Box => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
const area = (b: Box): number => Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
const mm = (px: number): string => `${Math.max(1, Math.round(px / MM))} mm`;

const styles = new WeakMap<Element, CSSStyleDeclaration>();
const styleOf = (el: Element): CSSStyleDeclaration => {
  let s = styles.get(el);
  if (!s) styles.set(el, (s = getComputedStyle(el)));
  return s;
};

const pagesOf = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(PAGES));
export const tagOf = (el: Element): string => {
  const names = (el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean).slice(0, 2).join(" ");
  return `<${el.tagName.toLowerCase()}${names ? ` class="${names}"` : ""}>`;
};
const fromOf = (el: Element): string | undefined => el.closest("[data-from]")?.getAttribute("data-from") ?? undefined;
const quote = (text: string): string => {
  const t = text.replace(/\s+/g, " ").trim();
  return `“${t.length > 48 ? `${t.slice(0, 46).trimEnd()}…` : t}”`;
};
const at = (page: number, el: Element): Pick<Finding, "page" | "element" | "from"> => ({ page: page + 1, element: tagOf(el), from: fromOf(el) });

/** The header, the footer and what is drawn behind every page, built in or the theme's own. */
const isAround = (el: Element): boolean => !!el.closest('.sk-chrome, .sk-watermark, [data-from^="templates/header."], [data-from^="templates/footer."], [data-from^="templates/background."]');

/** Not for reading: a drawing's decoration, or the watermark. */
const isDecoration = (el: Element): boolean => !!el.closest('[aria-hidden="true"], [role="presentation"], [role="none"], .sk-watermark');
/** Whether somebody chose that a text ends here, with dots. */
const endsWithDots = (el: Element): boolean => {
  const s = styleOf(el);
  return s.textOverflow === "ellipsis" || !["", "none"].includes(s.getPropertyValue("-webkit-line-clamp"));
};

/** One or a few characters as large as a hand: drawn with, and not for reading. */
const isOrnament = (el: Element, text: string): boolean => text.trim().length <= 3 && heightOf(el) >= 72;
/** How large its type is on the page. A drawing is as large as it is shown, whatever its own units. */
function heightOf(el: Element): number {
  const m = el.closest("svg") ? (el as SVGGraphicsElement).getScreenCTM?.() : null;
  return parseFloat(styleOf(el).fontSize) * (m ? Math.hypot(m.b, m.d) : 1);
}

/** Longhands: `font` is empty as soon as one of the things it can't say is set, as it is on every page. */
const FONT = ["font-family", "font-size", "font-style", "font-weight", "font-stretch", "font-feature-settings", "font-variation-settings", "font-variant-caps", "text-transform"];

interface Text {
  node: globalThis.Text;
  el: Element;
  text: string;
  lines: Box[];
  /** Nobody has to read it. */
  decoration: boolean;
}

/** Every text that can be seen on this page. */
function textsOn(page: Element): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode() as globalThis.Text | null; node; node = walker.nextNode() as globalThis.Text | null) {
    const el = node.parentElement;
    if (!el || !node.data.trim() || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    range.selectNodeContents(node);
    const lines = Array.from(range.getClientRects(), boxOf).filter((l) => area(l) > 0);
    if (lines.length) out.push({ node, el, text: node.data, lines, decoration: isDecoration(el) || isOrnament(el, node.data) });
  }
  return out;
}

/** What cuts off an element, from the inside out. The page is the last. */
function* cutters(el: Element, page: Element): Generator<{ by: Element; box: Box }> {
  let floating = styleOf(el).position === "absolute";
  let from: Element | null = el;
  for (from = el; from && from !== page; from = from.parentElement) {
    const s = styleOf(from);
    const holds = s.position !== "static" || s.transform !== "none";
    // What is placed goes past the boxes between it and the one it is placed in.
    if (from !== el && floating && !holds) continue;
    if (from !== el) floating = false;
    if (s.overflowX !== "visible" || s.overflowY !== "visible") {
      const r = from.getBoundingClientRect();
      const inside: Box = from instanceof HTMLElement ? { left: r.left + from.clientLeft, top: r.top + from.clientTop, right: r.right - parseFloat(s.borderRightWidth), bottom: r.bottom - parseFloat(s.borderBottomWidth) } : boxOf(r);
      yield { by: from, box: { left: s.overflowX === "visible" ? -Infinity : inside.left, right: s.overflowX === "visible" ? Infinity : inside.right, top: s.overflowY === "visible" ? -Infinity : inside.top, bottom: s.overflowY === "visible" ? Infinity : inside.bottom } };
    }
    if (s.position === "absolute") floating = true;
  }
  yield { by: page, box: boxOf(page.getBoundingClientRect()) };
}

/** How far a line sticks out, and where. A little above and below the letters is empty. */
function sticksOut(line: Box, box: Box, size: number): { side: "left" | "right" | "top" | "bottom"; by: number } | null {
  const air = Math.max(SLACK, size * 0.35);
  const over = [
    { side: "right", by: line.right - box.right, most: SLACK },
    { side: "left", by: box.left - line.left, most: SLACK },
    { side: "bottom", by: line.bottom - box.bottom, most: air },
    { side: "top", by: box.top - line.top, most: air },
  ] as const;
  return over.filter((o) => o.by > o.most).sort((a, b) => b.by - a.by)[0] ?? null;
}

function cutText(texts: Text[], page: HTMLElement, i: number): Finding[] {
  const out: Finding[] = [];
  for (const t of texts) {
    if (t.decoration) continue;
    const size = heightOf(t.el);
    for (const { by, box } of cutters(t.el, page)) {
      // Only for screen readers.
      if (by !== page && area(box) <= 16) break;
      const worst = t.lines.map((l) => sticksOut(l, box, size)).filter((o) => o !== null).sort((a, b) => b.by - a.by)[0];
      if (!worst) continue;
      if (by !== page && endsWithDots(by)) break;
      if (by === page) out.push({ kind: "past-page", ...at(i, t.el), message: `${quote(t.text)} goes ${mm(worst.by)} past the ${worst.side} edge of the page.`, fix: worst.side === "bottom" ? "Show less of it, or use <report-flow>, which goes on on a new page." : "Give it less width or a smaller size, and let it break (overflow-wrap: break-word)." });
      else out.push({ kind: "cut-off", ...at(i, t.el), message: `${quote(t.text)} is cut off at the ${worst.side} by ${tagOf(by)}.`, fix: "Give that box more room, make the text smaller, or leave out its overflow: hidden." });
      break;
    }
  }
  return out;
}

function pictures(page: HTMLElement, i: number): Finding[] {
  const out: Finding[] = [];
  for (const el of page.querySelectorAll<HTMLImageElement | SVGSVGElement>("img, svg")) {
    if (el.parentElement?.closest("svg") || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = boxOf(el.getBoundingClientRect());
    const isImage = el instanceof HTMLImageElement;
    const alt = isImage ? el.alt : (el.getAttribute("aria-label") ?? "");
    const what = `The ${isImage ? "picture" : "drawing"}${alt ? ` ${quote(alt)}` : ""}`;
    if (isImage && !el.naturalWidth) {
      out.push({ kind: "picture-missing", ...at(i, el), message: `${what} isn't there.`, fix: "Is it in the list of assets in theme.json, and does the value it comes from have one? Leave the <img> out with v-if when it is empty." });
      continue;
    }
    if (!area(r)) continue;
    if (isImage && styleOf(el).objectFit === "fill") {
      const s = styleOf(el);
      const w = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), h = el.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom);
      const off = w / h / (el.naturalWidth / el.naturalHeight);
      if (Math.abs(Math.log(off)) > 0.04) out.push({ kind: "picture-shape", ...at(i, el), message: `${what} is ${off > 1 ? "wider" : "narrower"} than it should be: it stands ${mm(w)} by ${mm(h)}, and its file is ${el.naturalWidth} by ${el.naturalHeight}.`, fix: "Give it only a width or only a height, or object-fit: contain." });
    }
    // Decoration often goes past an edge on purpose.
    if (isDecoration(el) || !alt) continue;
    for (const { by, box } of cutters(el, page)) {
      if (by === el) continue;
      const left = area(within(r, box)) / area(r);
      if (left > 0.985) continue;
      out.push({ kind: by === page ? "past-page" : "cut-off", ...at(i, el), message: `${Math.round((1 - left) * 100)}% of ${what[0]!.toLowerCase()}${what.slice(1)} is cut off${by === page ? " by the edge of the page" : ` by ${tagOf(by)}`}.`, fix: "Make it smaller (max-width: 100%), or give it an empty alt when it is only decoration." });
      break;
    }
  }
  return out;
}

/** Text of the page that stands on that of the header or the footer. */
function overMargins(texts: Text[], page: HTMLElement, i: number): Finding[] {
  const read = texts.filter((t) => !t.decoration);
  const around = read.filter((t) => isAround(t.el));
  const out: Finding[] = [];
  for (const t of read) {
    if (isAround(t.el)) continue;
    const over = around.find((a) => a.lines.some((l) => t.lines.some((m) => area(within(l, m)) > 0.2 * Math.min(area(l), area(m)))));
    if (over) out.push({ kind: "over-margin", ...at(i, t.el), message: `${quote(t.text)} stands on ${quote(over.text)} in the ${over.lines[0]!.top - page.getBoundingClientRect().top < page.offsetHeight / 2 ? "header" : "footer"}.`, fix: "Keep it inside the margins of the page (page.margins in theme.json), or use <report-flow>, which goes on on a new page." });
  }
  return out;
}

function emptyPage(texts: Text[], page: HTMLElement, i: number): Finding[] {
  const shows = texts.some((t) => !isAround(t.el)) || Array.from(page.querySelectorAll("img, svg, hr")).some((el) => !isAround(el) && area(el.getBoundingClientRect()) > 0);
  if (shows) return [];
  const el = page.querySelector(".sk-page-body [data-from]") ?? page;
  return [{ kind: "page-empty", ...at(i, el), message: "There is nothing on this page.", fix: "Leave the page out with v-if when it has nothing to show." }];
}

/** A word of a title that goes on on the next line without a hyphen. */
function brokenWords(texts: Text[], i: number): Finding[] {
  const out: Finding[] = [];
  const range = document.createRange();
  for (const t of texts) {
    if (t.decoration || t.lines.length < 2 || !t.el.closest(HEADING) || styleOf(t.el).hyphens === "auto") continue;
    for (const m of t.text.matchAll(/[\p{L}\p{M}\p{N}]{6,}/gu)) {
      range.setStart(t.node, m.index);
      range.setEnd(t.node, m.index + m[0].length);
      const tops = new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top)));
      if (tops.size < 2) continue;
      out.push({ kind: "word-broken", ...at(i, t.el), message: `${quote(m[0])} doesn't fit on a line, and is broken in the middle.`, fix: "Give the title more width or a smaller size: the longest word has to fit on a line, and Norwegian has long ones." });
      break;
    }
  }
  return out;
}

const HEADING = "h1, h2, h3, h4, h5, h6, [role=heading]";
const levelOf = (el: Element): number => Number(el.getAttribute("aria-level") ?? el.tagName.slice(1)) || 2;
function loneHeading(texts: Text[], pages: HTMLElement[], i: number): Finding[] {
  const page = pages[i]!;
  const next = pages[i + 1];
  if (page.dataset.kind !== "body" || next?.dataset.kind !== "body") return [];
  const inside = texts.filter((t) => page.querySelector(".sk-page-body")?.contains(t.el));
  const last = inside.at(-1);
  const heading = last?.el.closest(HEADING);
  // One by itself on its page is a title page.
  if (!heading || inside.every((t) => heading.contains(t.el))) return [];
  // The next page starts with a heading above it: there was nothing under this one.
  const first = textsOn(next).find((t) => next.querySelector(".sk-page-body")?.contains(t.el))?.el.closest(HEADING);
  if (first && levelOf(first) <= levelOf(heading)) return [];
  const bottom = heading.getBoundingClientRect().bottom;
  if (inside.some((t) => t.lines.some((l) => l.bottom > bottom + SLACK))) return [];
  if (Array.from(page.querySelectorAll(".sk-page-body :is(img, svg)")).some((p) => p.getBoundingClientRect().bottom > bottom + SLACK)) return [];
  return [{ kind: "heading-alone", ...at(i, heading), message: `The heading ${quote(heading.textContent ?? "")} is the last thing on the page, away from what it is about.`, fix: "Put data-keep on it, and let what follows be its next sibling: then they stay together." }];
}

function links(pages: HTMLElement[]): Finding[] {
  const ids = new Set(pages.flatMap((p) => [p, ...p.querySelectorAll("[id]")].map((e) => e.id)));
  return pages.flatMap((page, i) =>
    Array.from(page.querySelectorAll('a[href^="#"]')).flatMap((a): Finding[] => {
      let id = a.getAttribute("href")!.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        // Then it is looked for as it stands.
      }
      if (ids.has(id)) return [];
      return [{ kind: "link-dead", ...at(i, a), message: `The link ${quote(a.textContent ?? "")} leads to #${id}, which isn't in the report.`, fix: "Use the href that entries of toc, sections and findings have." }];
    }),
  );
}

/** The numbers in the contents, counted again from the pages. */
function pageNumbers(pages: HTMLElement[], countCover: boolean): Finding[] {
  const on = new Map<string, number>();
  let n = 0;
  for (const page of pages) {
    if (page.dataset.kind === "cover" && !countCover) continue;
    n++;
    for (const h of page.querySelectorAll("[id]")) if (h.id && !on.has(h.id)) on.set(h.id, n);
  }
  const out: Finding[] = [];
  const wrong = (i: number, el: Element, about: string, said: string, right: number, fix: string) => out.push({ kind: "page-number", ...at(i, el), message: said ? `${quote(about)} is said to be on page ${said}, and it is on page ${right}.` : `${quote(about)} has no page number.`, fix });
  pages.forEach((page, i) => {
    for (const slot of page.querySelectorAll<HTMLElement>("[data-for]")) {
      const right = on.get(slot.dataset.for ?? "");
      const said = slot.textContent?.trim() ?? "";
      if (right !== undefined && said !== String(right)) wrong(i, slot, slot.closest("a, li, tr, p")?.textContent ?? "", said, right, "Leave the element with :data-for empty. Flawtrail puts the number in.");
    }
    if (page.dataset.kind !== "toc") return;
    for (const a of page.querySelectorAll('a[href^="#"]')) {
      const row = a.closest("li, tr, p") ?? a;
      if (row.querySelector("[data-for]") || a.querySelector("[data-for]")) continue;
      const right = on.get(a.getAttribute("href")!.slice(1));
      const end = Array.from(row.querySelectorAll("*")).filter((e) => !e.children.length && e.textContent?.trim()).at(-1);
      const said = end?.textContent?.trim() ?? "";
      if (right !== undefined && end && end !== a && /^\d+$/.test(said) && said !== String(right)) wrong(i, end, a.textContent ?? "", said, right, 'Let Flawtrail put the number in: <span :data-for="entry.id"></span>.');
    }
  });
  return out;
}

/** "rgba(…)", "color(srgb …)" and whatever else a computed colour can be, as numbers. */
const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
const colours = new Map<string, InkedText["colour"]>();
function colourOf(css: string): InkedText["colour"] {
  let c = colours.get(css);
  if (!c) {
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = css;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
    colours.set(css, (c = [r!, g!, b!, a! / 255]));
  }
  return c;
}

function inkOf(t: Text, page: HTMLElement, i: number): InkedText | null {
  if (t.decoration) return null;
  const s = styleOf(t.el);
  const inDrawing = !!t.el.closest("svg");
  const fill = inDrawing ? s.fill : s.getPropertyValue("-webkit-text-fill-color") || s.color;
  // Filled with a gradient or a pattern.
  if (/^url\(/.test(fill) || s.backgroundClip === "text") return null;
  const [r, g, b, alpha] = colourOf(fill);
  let opacity = alpha * (inDrawing ? Number(s.fillOpacity) : 1);
  for (let el: Element | null = t.el; el && el !== page.parentElement; el = el.parentElement) opacity *= Number(styleOf(el).opacity);
  if (opacity < 0.05) return null;
  const corner = page.getBoundingClientRect();
  const size = heightOf(t.el);
  const large = size >= 24 || (size >= 18.6 && Number(s.fontWeight) >= 700);
  return {
    page: i + 1, element: tagOf(t.el), from: fromOf(t.el), text: t.text,
    lines: t.lines.map((l) => within(l, boxOf(corner))).filter((l) => area(l) > 0).map((l) => ({ x: l.left - corner.left, y: l.top - corner.top, width: l.right - l.left, height: l.bottom - l.top })),
    colour: [r, g, b, opacity], needs: large ? 3 : 4.5,
  };
}

let inked = new Map<number, InkedText[]>();

function inspect(before: string[], countCover: boolean): Inspection {
  const pages = pagesOf();
  const findings: Finding[] = [...links(pages), ...pageNumbers(pages, countCover)];
  const fonts = new Map<string, FontUse & { set: Set<string> }>();
  const seen = new Set(before);
  const contrastPages: number[] = [];
  inked = new Map();
  pages.forEach((page, i) => {
    const texts = textsOn(page);
    findings.push(...cutText(texts, page, i), ...pictures(page, i), ...overMargins(texts, page, i), ...brokenWords(texts, i), ...emptyPage(texts, page, i), ...loneHeading(texts, pages, i));
    let isNew = ["cover", "page"].includes(page.dataset.kind ?? "");
    const inks: InkedText[] = [];
    for (const t of texts) {
      const s = styleOf(t.el);
      if (!t.el.closest(".sk-watermark")) {
        const style = FONT.map((p) => `${p}:${s.getPropertyValue(p)}`).join(";");
        const use = fonts.get(style) ?? { family: s.fontFamily.split(",")[0]!.trim().replace(/^["']|["']$/g, ""), style, characters: "", page: i + 1, element: tagOf(t.el), from: fromOf(t.el), set: new Set<string>() };
        for (const c of t.text) if (c.trim()) use.set.add(c);
        fonts.set(style, use);
      }
      const ink = inkOf(t, page, i);
      if (!ink) continue;
      inks.push(ink);
      const parents: string[] = [];
      for (let el: Element | null = t.el; el && el !== page; el = el.parentElement) parents.push(`${el.tagName}.${el.getAttribute("class") ?? ""}[${styleOf(el).backgroundColor}]`);
      const sign = `${ink.colour} ${ink.needs} ${ink.from} ${parents.join(" ")}`;
      if (!seen.has(sign)) isNew = true;
      seen.add(sign);
    }
    inked.set(i + 1, inks);
    if (isNew) contrastPages.push(i + 1);
  });
  return { findings, fonts: Array.from(fonts.values(), ({ set, ...f }) => ({ ...f, characters: [...set].join("") })), contrastPages, seen: [...seen] };
}

// ── Contrast ──

const light = (c: number): number => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = (r: number, g: number, b: number): number => 0.2126 * light(r) + 0.7152 * light(g) + 0.0722 * light(b);
const hex = (c: readonly number[]): string => `#${c.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;
/** How much of the ground has to be one colour to be sure of it. */
const PLAIN = 0.85;
/** How much of it may be hard to read on before a person should look. */
const LITTLE = 0.12;

async function contrast(number: number, picture: string): Promise<Finding[]> {
  const image = new Image();
  image.src = picture;
  await image.decode();
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(image, 0, 0);
  const out: Finding[] = [];
  for (const t of inked.get(number) ?? []) {
    /** The colours behind it, and how much of each. */
    const grounds = new Map<number, number>();
    let all = 0;
    for (const l of t.lines) {
      const [x, y] = [Math.round(l.x), Math.round(l.y + l.height * 0.12)];
      const [w, h] = [Math.max(1, Math.round(l.width)), Math.max(1, Math.round(l.height * 0.76))];
      const { data } = g.getImageData(x, y, w, h);
      for (let i = 0; i < data.length; i += 4) {
        if (!data[i + 3]) continue;
        const key = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
        grounds.set(key, (grounds.get(key) ?? 0) + 1);
        all++;
      }
    }
    if (!all) continue;
    const [r, gr, b, a] = t.colour;
    const rated = Array.from(grounds, ([key, n]) => {
      const ground = [key >> 16, (key >> 8) & 255, key & 255] as const;
      const ink = [r, gr, b].map((c, i) => c * a + ground[i]! * (1 - a)) as [number, number, number];
      const [x, y] = [luminance(...ink), luminance(...ground)];
      return { ground, ink, share: n / all, ratio: (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) };
    });
    // A colour goes together with those next to it: a picture is never quite even.
    const main = rated.reduce((p, q) => (q.share > p.share ? q : p));
    const near = (q: (typeof rated)[number]) => q.ground.every((c, i) => Math.abs(c - main.ground[i]!) < 14);
    const share = rated.filter(near).reduce((n, q) => n + q.share, 0);
    const says = (ratio: number) => (Math.floor(ratio * 10) / 10).toFixed(1);
    const place = { kind: "contrast" as const, page: t.page, element: t.element, from: t.from };
    if (share >= PLAIN) {
      if (main.ratio < t.needs - 0.05) out.push({ ...place, message: `${quote(t.text)} is hard to read: ${hex(main.ink)} on ${hex(main.ground)} is ${says(main.ratio)} to 1, and it needs ${t.needs}.`, fix: "Use a darker or lighter colour: readable(colour, background) gives the nearest one that can be read." });
      continue;
    }
    const poor = rated.filter((q) => q.ratio < t.needs - 0.05);
    if (poor.reduce((n, q) => n + q.share, 0) > LITTLE) {
      const worst = poor.reduce((p, q) => (q.share > p.share ? q : p));
      out.push({ ...place, unsure: true, message: `${quote(t.text)} stands on a picture or drawing, and is hard to read on parts of it: ${says(worst.ratio)} to 1 on ${hex(worst.ground)}, and it needs ${t.needs}.`, fix: "Look at it. An even surface behind the text always works." });
    }
  }
  return out;
}

// ── Fonts ──

const PROBE = "flawtrail-probe";
function probe(texts: { style: string; text: string }[]) {
  document.getElementById(PROBE)?.remove();
  if (!texts.length) return;
  const box = document.createElement("div");
  box.id = PROBE;
  box.style.cssText = "position:absolute;left:0;top:0;width:2000px";
  for (const { style, text } of texts) {
    const el = document.createElement("div");
    el.style.cssText = style;
    el.textContent = text;
    box.append(el);
  }
  document.body.append(box);
}

export const inspectorFor = (countCover: boolean): Inspector => ({ inspect: (seen) => inspect(seen, countCover), contrast, probe });
