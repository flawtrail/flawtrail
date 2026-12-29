import { cssWithPlaces } from "@flawtrail/renderer";
import type { Link, Rule, Source, Styles } from "../../src/inspection";
import { linkTo, nameOf, selectableAt, sourceOf, type Surface } from "./find";

// Which rules make an element look as it does: those of the theme with their line, and the ones
// of Flawtrail that they stand against. A browser tells this only to its own tools, so the rules
// are read from its stylesheets and put in the order of the cascade here.

/** What an element takes from the one around it when nothing sets it. */
const INHERITED = /^(?:color|font(?:-.*)?|line-height|letter-spacing|word-spacing|word-break|overflow-wrap|text-(?:align(?:-last)?|indent|transform|shadow|wrap.*|rendering)|white-space(?:-.*)?|hyphens|list-style(?:-.*)?|quotes|tab-size|direction|visibility|orphans|widows|border-collapse|border-spacing|caption-side|empty-cells|fill(?:-.*)?|stroke(?:-.*)?|print-color-adjust|font-variant.*)$/;
/** What the style attribute is called among the selectors. */
const ATTRIBUTE = "style";
const PARTS = /::?(before|after|marker|first-line|first-letter)$/;
/** Of Flawtrail's own CSS only what is about reports. The rest is how every page of the web begins. */
const OURS = /^(?!.*\.kit-).*(?:\.sk-|\[data-)/s;

type Weight = readonly [number, number, number];
const ZERO: Weight = [0, 0, 0];
const plus = (a: Weight, b: Weight): Weight => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const compare = (a: readonly number[], b: readonly number[]): number => a.map((n, i) => n - b[i]!).find((n) => n) ?? 0;

/** Splits at a sign that isn't in brackets or quotes. */
function split(s: string, sign: string): string[] {
  const out = [""];
  let depth = 0;
  for (const [part] of s.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\\.|[^]/g)) {
    if (/^[([{]$/.test(part)) depth++;
    else if (/^[)\]}]$/.test(part)) depth--;
    if (part === sign && !depth) out.push("");
    else out[out.length - 1] += part;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

/** How much a selector weighs: ids, classes, tags. */
export function weightOf(selector: string): Weight {
  let out = ZERO;
  let rest = selector.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  // What takes selectors itself, from the inside out.
  for (let m; (m = /:(is|not|has|where|(?:nth-(?:last-)?child))\(([^()]*)\)/.exec(rest)); rest = rest.replace(m[0], " ")) {
    const inner = m[1]!.startsWith("nth") ? (/ of (.*)$/.exec(m[2]!)?.[1] ?? "") : m[2]!;
    const most = split(inner, ",").map(weightOf).sort(compare).at(-1) ?? ZERO;
    if (m[1] !== "where") out = plus(out, m[1]!.startsWith("nth") ? plus(most, [0, 1, 0]) : most);
  }
  const count = (re: RegExp) => {
    const n = rest.match(re)?.length ?? 0;
    rest = rest.replace(re, " ");
    return n;
  };
  const attributes = count(/\[[^\]]*\]/g);
  const elements = count(/::[\w-]+(?:\([^)]*\))?/g) + count(/:(?:before|after|first-line|first-letter)\b/g);
  const pseudo = count(/:[\w-]+(?:\([^)]*\))?/g);
  const ids = count(/#(?:\\.|[\w-]|[^\0-\x7f])+/g);
  const classes = count(/\.(?:\\.|[\w-]|[^\0-\x7f])+/g);
  return plus(out, [ids, attributes + pseudo + classes, elements + (rest.match(/[a-z][\w-]*/gi)?.length ?? 0)]);
}

/** A rule as it stands in its stylesheet, with all that is around it. */
interface Found {
  style: CSSStyleDeclaration;
  /** Ready to try on an element, one for each selector of a list. */
  selectors: { text: string; test: string; weight: Weight; part: string | null }[];
  /** What it is limited to (@scope), as a selector. */
  scope: string | null;
  around: string[];
  layer: string;
  source: Source | null;
  own: boolean;
}

interface Around {
  parents: { test: string; weight: Weight }[] | null;
  scope: string | null;
  around: string[];
  layer: string;
}

const sourceIn = (rule: CSSRule | undefined): Source | null => {
  const [, file, line] = /^"?(.+):(\d+)"?$/.exec((rule as CSSStyleRule | undefined)?.style?.getPropertyValue("--from").trim() ?? "") ?? [];
  return file ? { file, line: Number(line), column: 1 } : null;
};

/** `twin` has the same rules in the same order, with the place of each in the theme. */
function* read(rules: CSSRuleList, twin: CSSRuleList | undefined, at: Around, own: boolean, layers: string[]): Generator<Found> {
  let source: Source | null = null;
  for (const [i, rule] of Array.from(rules).entries()) {
    const other = twin?.[i];
    const inside = (rule as CSSGroupingRule).cssRules;
    const next = (other as CSSGroupingRule | undefined)?.cssRules;
    if (rule instanceof CSSStyleRule) {
      source = sourceIn(other);
      const parents = at.parents;
      const selectors = split(rule.selectorText, ",").map((text) => {
        const part = PARTS.exec(text)?.[1] ?? null;
        let test = part ? text.replace(PARTS, "") || "*" : text;
        let weight = weightOf(text);
        if (parents) {
          if (!test.includes("&")) test = `& ${test}`;
          const most = parents.map((p) => p.weight).sort(compare).at(-1)!;
          for (let n = test.split("&").length; n > 1; n--) weight = plus(weight, most);
          test = test.replaceAll("&", `:is(${parents.map((p) => p.test).join(",")})`);
        }
        if (at.scope) test = test.replaceAll(":scope", `:is(${at.scope})`);
        // A browser writes "& .a" for the ".a" that somebody wrote.
        return { text: text.replace(/^& /, ""), test, weight, part };
      });
      if (rule.style.length) yield { style: rule.style, selectors, scope: at.scope, around: at.around, layer: at.layer, source, own };
      yield* read(inside, next, { ...at, parents: selectors }, own, layers);
    } else if (typeof CSSNestedDeclarations !== "undefined" && rule instanceof CSSNestedDeclarations) {
      const parents = at.parents ?? [];
      yield { style: rule.style, selectors: parents.map((p) => ({ text: "&", test: p.test, weight: p.weight, part: null })), scope: at.scope, around: at.around, layer: at.layer, source, own };
    } else if (typeof CSSScopeRule !== "undefined" && rule instanceof CSSScopeRule) yield* read(inside, next, { ...at, scope: rule.start, parents: null }, own, layers);
    else if (rule instanceof CSSMediaRule) {
      if (matchMedia(rule.conditionText).matches) yield* read(inside, next, { ...at, around: [...at.around, `@media ${rule.conditionText}`] }, own, layers);
    } else if (rule instanceof CSSSupportsRule) {
      if (CSS.supports(rule.conditionText)) yield* read(inside, next, { ...at, around: [...at.around, `@supports ${rule.conditionText}`] }, own, layers);
    } else if (rule instanceof CSSLayerStatementRule) for (const n of rule.nameList) name(at.layer, n, layers);
    else if (rule instanceof CSSLayerBlockRule) yield* read(inside, next, { ...at, layer: name(at.layer, rule.name || `(${layers.length})`, layers) }, own, layers);
    else if (rule instanceof CSSContainerRule) yield* read(inside, next, { ...at, around: [...at.around, `@container ${rule.conditionText}`] }, own, layers);
  }
}
function name(around: string, layer: string, layers: string[]): string {
  const full = around ? `${around}.${layer}` : layer;
  if (!layers.includes(full)) layers.push(full);
  return full;
}

/** Every rule of the page, the theme's with their places. Made once for each version of the theme. */
function rulesOf({ sheets, ctx }: Surface): { rules: Found[]; layers: string[] } {
  const layers: string[] = [];
  const doc = sheets[0]?.closest(".sk-doc");
  const places = cssWithPlaces(ctx);
  const twin = (css: string): CSSRuleList => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet.cssRules;
  };
  const rules: Found[] = [];
  const start: Around = { parents: null, scope: null, around: [], layer: "" };
  for (const sheet of Array.from(document.styleSheets)) {
    const node = sheet.ownerNode as Element | null;
    const theme = node?.hasAttribute("data-flawtrail-theme");
    const components = node?.hasAttribute("data-flawtrail-components");
    // Another document on the page has a theme of its own.
    if ((theme || components || node?.hasAttribute("data-flawtrail-fonts")) && !doc?.contains(node)) continue;
    rules.push(...read(sheet.cssRules, theme ? twin(places.theme) : components ? twin(places.components) : undefined, start, !!(theme || components), layers));
  }
  // In the order they were named, and what is in a layer itself after the layers in it.
  const named = [...layers];
  const path = (layer: string) => layer.split(".").map((_, i, all) => named.indexOf(all.slice(0, i + 1).join(".")));
  layers.sort((a, b) => {
    const [p, q] = [path(a), path(b)];
    return Array.from({ length: Math.max(p.length, q.length) }, (_, i) => (p[i] ?? Infinity) - (q[i] ?? Infinity)).find((n) => n) ?? 0;
  });
  return { rules, layers };
}

interface Won {
  rank: readonly number[];
  by: object;
}
interface Hit {
  found: Pick<Found, "style" | "around" | "source" | "own">;
  selector: string;
  part: string | null;
  /** Without `!important`: layer, style attribute, weight, order. */
  rank: number[];
  layer: number;
}

/** The rules that apply to an element, the strongest first. */
function hits(el: Element, { rules, layers }: ReturnType<typeof rulesOf>, on: Surface): Hit[] {
  const out: Hit[] = [];
  for (const [order, r] of rules.entries()) {
    if (r.scope && !el.closest(r.scope)) continue;
    const best = new Map<string | null, Found["selectors"][number]>();
    for (const s of r.selectors) {
      let fits = false;
      try {
        fits = el.matches(s.test);
      } catch {
        // A selector that says something about the browser and not about an element.
      }
      const old = best.get(s.part);
      if (fits && (!old || compare(s.weight, old.weight) > 0)) best.set(s.part, s);
    }
    // What is in no layer is stronger than any that is.
    const layer = r.layer ? layers.indexOf(r.layer) : layers.length;
    for (const [part, s] of best) out.push({ found: r, selector: s.text, part, layer, rank: [layer, 0, ...s.weight, order] });
  }
  const { style } = el as HTMLElement;
  const source = sourceOf(el, on);
  if (style?.length) out.push({ found: { style, around: [], source, own: !!source }, selector: ATTRIBUTE, part: null, layer: layers.length, rank: [layers.length, 1, 0, 0, 0, 0] });
  return out.sort((a, b) => compare(b.rank, a.rank));
}

/** The declarations as somebody wrote them: `padding: 1mm`, and not one for each side. */
function declarationsOf(style: CSSStyleDeclaration): { name: string; value: string; important: boolean; sets: string[] }[] {
  const scratch = document.createElement("i").style;
  return split(style.cssText, ";").flatMap((line) => {
    const [, name = "", all = ""] = /^([\w-]+)\s*:\s*([^]*)$/.exec(line) ?? [];
    if (!name) return [];
    const important = /\s*!\s*important$/.test(all);
    scratch.cssText = line;
    return [{ name, value: all.replace(/\s*!\s*important$/, "").slice(0, 400), important, sets: Array.from(scratch) }];
  });
}

const cache = new WeakMap<object, ReturnType<typeof rulesOf>>();

const MOST = 40;
export function stylesOf(el: HTMLElement, on: Surface): Styles {
  if (!cache.has(on.ctx)) cache.set(on.ctx, rulesOf(on));
  const known = cache.get(on.ctx)!;
  /** Who set each property, for the element itself and for each part like ::before. */
  const won = new Map<string, Won>();
  const lists: { hit: Hit; from: Link | null; declarations: (ReturnType<typeof declarationsOf>[number] & { by: object })[] }[] = [];
  let distance = 0;
  for (let at: Element | null = el; at?.closest(".sk-doc"); at = at.parentElement, distance++) {
    // It has no ref when it can't be selected itself.
    const from = distance ? (selectableAt(at) === at ? linkTo(at, on) : { ref: "", name: nameOf(at) }) : null;
    for (const hit of hits(at, known, on)) {
      if (distance && hit.part) continue;
      const declarations = declarationsOf(hit.found.style).filter((d) => !distance || d.sets.some((p) => INHERITED.test(p))).map((d) => ({ ...d, by: {} }));
      for (const d of declarations) {
        // An important one is stronger the lower its layer is.
        const rank = [-distance, d.important ? 1 : 0, d.important ? -hit.layer : 0, ...hit.rank];
        for (const p of d.sets) {
          if (distance && !INHERITED.test(p)) continue;
          const key = `${hit.part ?? ""} ${p}`;
          if (compare(rank, won.get(key)?.rank ?? rank.map(() => -Infinity)) > 0) won.set(key, { rank, by: d.by });
        }
      }
      if (declarations.length && (hit.found.own || OURS.test(hit.selector) || hit.selector === ATTRIBUTE)) lists.push({ hit, from, declarations });
    }
  }
  const rules = lists.map(({ hit, from, declarations }): Rule => ({
    selector: hit.selector.slice(0, 400),
    source: hit.found.source,
    own: hit.found.own,
    around: hit.found.around.map((s) => s.slice(0, 200)).slice(0, 8),
    from,
    part: hit.part && `::${hit.part}`,
    declarations: declarations.slice(0, 80).map(({ name, value, important, sets, by }) => ({ name: name.slice(0, 80), value, important, lost: !name.startsWith("--") && !sets.some((p) => won.get(`${hit.part ?? ""} ${p}`)?.by === by) })),
  }));
  // The theme's own first: that is what somebody can change.
  const sorted = [...rules.filter((r) => r.own), ...rules.filter((r) => !r.own)];
  const css = getComputedStyle(el);
  const names = new Set(["display", "font-family", "font-size", "line-height", "color", ...rules.filter((r) => r.own && !r.part).flatMap((r) => r.declarations.filter((d) => !d.lost && !d.name.startsWith("--")).map((d) => d.name))]);
  return {
    rules: sorted.slice(0, MOST),
    computed: [...names].sort().slice(0, 60).flatMap((name) => {
      const value = css.getPropertyValue(name);
      return value ? [{ name, value: value.slice(0, 400) }] : [];
    }),
    more: Math.max(0, sorted.length - MOST),
  };
}
