import { outline, type Audience, type Brief, type Section, type Slide } from "./deck.ts";

export const palettes = {
  Orbit: { background: "#161634", accent: "#654bea" },
  Lagoon: { background: "#083b42", accent: "#047f77" },
  Ember: { background: "#4b1e33", accent: "#c44350" },
  Graphite: { background: "#202733", accent: "#365e91" },
};
export const fonts = ["Flawtrail", "System", "Georgia", "Monospace"] as const;
export const fontFamily = { Flawtrail: '"Flawtrail",system-ui,sans-serif', System: "system-ui,sans-serif", Georgia: "Georgia,serif", Monospace: "monospace" };
export type Brand = { theme: keyof typeof palettes; accent: string; background: string; font: typeof fonts[number]; name: string; logo: string };
export const standard: Brand = { theme: "Orbit", ...palettes.Orbit, font: "Flawtrail", name: "", logo: "" };
type Copy = Omit<Slide, "section">;
export type Page = { id: string; section: Section; executive: Partial<Copy>; technical: Partial<Copy> };
export type Deck = { brand: Brand; pages: Page[]; brief: Brief; removed: Section[] };
export type Action = {
  op: "edit" | "add" | "duplicate" | "remove" | "move" | "brand" | "reset";
  slide?: string; newId?: string; audience?: Audience; position?: number;
  title?: string; body?: string; lines?: string[];
  theme?: Brand["theme"]; accent?: string; background?: string; font?: Brand["font"]; name?: string; logo?: string;
};
export const modes: Audience[] = ["executive", "technical"];
export const generatedId = (s: Section) => s.toLowerCase().replace(" ", "-");
const linked = (section: Section): Page => ({ id: generatedId(section), section, executive: {}, technical: {} });
export const fresh = (brief: Brief, brand = standard): Deck => ({
  brief, brand, pages: outline(brief, "executive").map(s => linked(s.section)), removed: [],
});
export function slides(deck: Deck, audience: Audience): Slide[] {
  const base = outline(deck.brief, audience);
  return deck.pages.map(page => {
    const source = base.find(s => s.section === page.section);
    const custom = page[audience];
    return { section: page.section, title: custom.title ?? source?.title ?? "New slide",
      body: custom.body ?? source?.body ?? "", lines: custom.lines ?? source?.lines ?? [] };
  });
}

function line(v: unknown, max: number) {
  if (typeof v !== "string" || v.length > max) throw new Error("Use at most " + max + " characters.");
  return v.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").trim();
}
function theme(brand: Brand, a: Action) {
  const next = { ...brand };
  if (a.theme !== undefined) {
    if (typeof a.theme !== "string" || !Object.hasOwn(palettes, a.theme)) throw new Error("Unknown theme.");
    Object.assign(next, palettes[a.theme], { theme: a.theme });
  }
  if (a.name !== undefined) next.name = line(a.name, 60);
  if (a.font !== undefined) {
    if (!fonts.includes(a.font)) throw new Error("Unknown typeface.");
    next.font = a.font;
  }
  for (const key of ["accent", "background"] as const) {
    const v = a[key];
    if (v === undefined) continue;
    if (typeof v !== "string" || !/^#[0-9a-f]{6}$/i.test(v)) throw new Error("Choose a six-digit hex colour.");
    next[key] = v;
  }
  if (a.logo !== undefined) {
    if (typeof a.logo !== "string" || a.logo.length > 36000 || (a.logo && !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(a.logo)))
      throw new Error("Use a small PNG logo.");
    next.logo = a.logo;
  }
  return next;
}
export function change(deck: Deck, a: Action) {
  if (a.op === "brand") { deck.brand = theme(deck.brand, a); return; }
  const i = deck.pages.findIndex(s => s.id === a.slide);
  const page = deck.pages[i];
  if (a.op === "add" || a.op === "duplicate") {
    if (deck.pages.length >= 24) throw new Error("A presentation can have up to 24 slides.");
    if (typeof a.newId !== "string" || !/^custom-[a-z0-9-]{1,55}$/.test(a.newId) || deck.pages.some(s => s.id === a.newId)) throw new Error("Invalid new slide identifier.");
    if (a.op === "duplicate" && !page) throw new Error("Choose a slide to duplicate.");
    const copy = (audience: Audience) => {
      if (a.op === "duplicate") {
        const { title, body, lines } = slides(deck, audience)[i]!;
        return { title, body, lines: [...lines] };
      }
      return { title: line(a.title ?? "New slide", 120) || "New slide", body: "", lines: [] };
    };
    const item: Page = { id: a.newId, section: "Custom", executive: copy("executive"), technical: copy("technical") };
    if (a.slide && !page) throw new Error("Choose an existing slide.");
    deck.pages.splice(page ? i + 1 : deck.pages.length, 0, item);
    return;
  }
  if (!page) throw new Error("This slide no longer exists.");
  switch (a.op) {
    case "edit": {
      const mode = a.audience ?? "executive";
      if (!modes.includes(mode)) throw new Error("Unknown audience.");
      const fields = page[mode];
      if (a.title !== undefined) {
        fields.title = line(a.title, 120);
        if (!fields.title) throw new Error("Enter a slide title.");
      }
      if (a.body !== undefined) fields.body = line(a.body, 280);
      if (a.lines !== undefined) {
        if (!Array.isArray(a.lines) || a.lines.length > 5) throw new Error("Use up to five bullet points.");
        fields.lines = a.lines.map(l => line(l, 120)).filter(Boolean);
      }
      break;
    }
    case "reset":
      if (page.section === "Custom" || !a.audience || !modes.includes(a.audience)) throw new Error("Choose a generated slide.");
      page[a.audience] = {};
      break;
    case "move":
      if (!Number.isInteger(a.position) || !a.position || a.position < 1 || a.position > deck.pages.length) throw new Error("Choose an existing slide position.");
      deck.pages.splice(i, 1);
      deck.pages.splice(a.position - 1, 0, page);
      break;
    case "remove":
      if (deck.pages.length <= 1) throw new Error("Keep at least one slide.");
      if (page.section !== "Custom") deck.removed.push(page.section);
      deck.pages.splice(i, 1);
      break;
    default: throw new Error("Unknown edit.");
  }
}

// Only linked fields change. If a finding changes identity, retain edited copy
// as a separate slide so it never gets attributed to the new lead finding.
export function refresh(deck: Deck, brief: Brief) {
  const next = fresh(brief);
  const keep: Page[] = [];
  const ids = deck.pages.map(p => p.id);
  for (const p of deck.pages) {
    const available = next.pages.some(n => n.section === p.section);
    const changed = p.section === "Key finding" && deck.brief.lead?.id !== brief.lead?.id;
    if (p.section === "Custom" || (available && !changed)) keep.push(p);
    else if (modes.some(m => Object.keys(p[m]).length)) {
      const copy = (mode: Audience) => {
        const { title, body, lines } = slides({ ...deck, pages: [p] }, mode)[0]!;
        return { title, body, lines };
      };
      let n = 1;
      while (ids.includes("custom-kept-" + n)) n++;
      ids.push("custom-kept-" + n);
      keep.push({ id: "custom-kept-" + n, section: "Custom", executive: copy("executive"), technical: copy("technical") });
    }
    if (available && changed) keep.push(linked(p.section));
  }
  for (const page of next.pages) {
    if (keep.some(p => p.section === page.section) || deck.removed.includes(page.section)) continue;
    const last = keep.findIndex(p => p.section === "Close");
    keep.splice(last < 0 ? keep.length : last, 0, page);
  }
  if (!keep.length) throw new Error("No linked slides remain. Add a slide before refreshing.");
  if (keep.length > 24) throw new Error("Remove a slide to make room for new findings.");
  deck.pages = keep;
  deck.brief = brief;
}
