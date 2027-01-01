import type { FindingDetail, FindingSummary, Flawtrail } from "@flawtrail/plugin-kit";

export type Audience = "executive" | "technical";
export const sections = ["Opening", "Summary", "Key finding", "Action plan", "Close", "Custom"] as const;
export type Section = typeof sections[number];
export type Slide = { section: Section; title: string; body: string; lines: string[] };
export const levels = ["critical", "high", "medium", "low", "info"] as const;
export type Counts = Record<typeof levels[number], number>;

const tidy = (s: string, max = 100) => {
  const line = s.replace(/[\u0000-\u0020\u007f-\u009f\u2028-\u202e\u2066-\u2069\ufeff]+/g, " ").trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1).replace(/[\ud800-\udbff]$/, "");
  const sentence = cut.lastIndexOf(". ");
  if (sentence > max * .45) return cut.slice(0, sentence + 1);
  const word = cut.lastIndexOf(" ");
  return (word > max * .7 ? cut.slice(0, word) : cut).trimEnd() + "…";
};
const plain = (s: string) => tidy(s.trim().replace(/^[-+] /, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
  .replace(/[\x60*_#]/g, ""), 176);
const quantity = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
const date = (s: string | null) => s?.slice(0, 10) ?? "";
const pending = (f: FindingSummary) => f.status !== "resolved" && f.status !== "risk_accepted" && f.status !== "false_positive";
const higher = (a: FindingSummary, b: FindingSummary) => Number(pending(b)) - Number(pending(a)) ||
  levels.indexOf(a.severity) - levels.indexOf(b.severity) || (b.cvss?.score ?? 0) - (a.cvss?.score ?? 0) || a.id.localeCompare(b.id);

export async function prepare(api: Flawtrail, engagement: string) {
  const e = await api.engagements.get(engagement);
  const counts: Counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  const top: FindingSummary[] = [];
  let total = 0, outstanding = 0, retests = 0, urgent = 0;
  let after: string | undefined;
  do {
    const page = await api.findings.list({ engagementId: e.id, limit: 200, after });
    for (const f of page.items) {
      if (!f.released || f.engagement.id !== e.id || f.status === "false_positive") continue;
      counts[f.severity]++;
      total++;
      if (pending(f)) {
        outstanding++;
        if (f.status === "ready_for_retest") retests++;
        if (f.severity === "critical" || f.severity === "high") urgent++;
      }
      top.push(f);
      top.sort(higher);
      if (top.length > 3) top.pop();
    }
    after = page.next ?? undefined;
  } while (after);
  const lead = top[0];
  const detail = lead ? await api.findings.get(lead.id) : null;
  if (detail && (!detail.released || detail.engagement.id !== e.id || detail.id !== lead?.id))
    throw new Error("The findings changed. Refresh the debrief.");
  return {
    id: e.id, code: e.code, title: tidy(e.title, 110), customer: tidy(e.customer || api.organisation, 80),
    date: date(e.deliveredAt || e.endDate), total, outstanding, urgent, retests, counts,
    actions: top.filter(pending).map(f => ({ title: tidy(f.title, 64), ref: f.ref, due: date(f.dueAt), retest: f.status === "ready_for_retest" })),
    lead: detail ? focus(detail) : null,
  };
}
function focus(f: FindingDetail) {
  return {
    id: f.id, title: tidy(f.title, 96), ref: f.ref, impact: plain(f.impact), recommendation: plain(f.recommendation),
    score: f.cvss?.score, severity: f.severity, system: tidy(f.system?.name || "", 60), cwe: f.cwe,
    status: (f.status || "released").replaceAll("_", " "),
  };
}
export type Brief = Awaited<ReturnType<typeof prepare>>;

export function outline(b: Brief, audience: Audience): Slide[] {
  const tech = audience === "technical";
  const focus = b.lead;
  const slides: Slide[] = [
    { section: "Opening", title: b.title,
      body: [tech ? "Technical review" : "Executive briefing", b.customer, b.date].filter(Boolean).join(" · "), lines: [] },
    { section: "Summary", title: b.total ? quantity(b.total, "released finding") : "No released findings",
      body: !b.total ? "This briefing includes released findings only. Refresh after publication." :
        b.outstanding ? b.outstanding + (b.outstanding === 1 ? " still needs action, including " : " still need action, including ") + b.urgent + " rated high or critical." : "No outstanding actions on the released findings.",
      lines: b.total ? levels.filter(l => b.counts[l]).map(l => l[0]!.toUpperCase() + l.slice(1) + " · " + b.counts[l]) : [] },
  ];
  if (focus) {
    const label = [focus.severity.toUpperCase(), focus.status, focus.system].filter(Boolean).join(" · ");
    const ids = [focus.ref, focus.score != null ? "CVSS " + focus.score : "", focus.cwe ? "CWE-" + focus.cwe : ""].filter(Boolean).join(" · ");
    slides.push({ section: "Key finding", title: focus.title, body: tech ? focus.recommendation || focus.impact : focus.impact || focus.recommendation,
      lines: [label, tech ? ids : ""].filter(Boolean) });
  }
  if (b.actions.length) slides.push({ section: "Action plan",
    title: b.outstanding > b.actions.length ? "First priorities" : "Next steps",
    body: b.retests ? quantity(b.retests, "finding") + " ready for retest." : "Agree on an owner and a retest date for each priority.",
    lines: b.actions.map(f => [tech ? f.ref : "", (f.retest ? "Retest · " : "") + f.title, f.due && "Due " + f.due].filter(Boolean).join(" · ")) });
  slides.push({ section: "Close", title: "Questions & decisions",
    body: b.outstanding ? "Confirm owners, due dates and the next review." : "Agree on any follow-up work and the next review.", lines: [] });
  return slides;
}

// Slidev source may be compiled as Vue outside this sandbox. Keep the structure,
// layouts and directives constant. Data stays on one line inside literal spans.
export function lightCover(hex: string) {
  const tone = parseInt(hex.slice(1), 16);
  return ((tone >> 16) * 299 + ((tone >> 8) & 255) * 587 + (tone & 255) * 114) > 155000;
}
const literal = (s: string) => "<span v-pre>" + tidy(s, 340).replace(/[^\p{L}\p{N} ]/gu, c => "&#" + c.codePointAt(0) + ";") + "</span>";
export function markdown(slides: Slide[], brand?: import("./editor.ts").Brand) {
  const font = { Flawtrail: "system-ui", System: "system-ui", Georgia: "Georgia", Monospace: "monospace" };
  const style = brand ? "<style> .slidev-layout {font-family:" + font[brand.font] + "} .slidev-layout.cover,.slidev-layout.center {background:" +
    brand.background + ";color:" + (lightCover(brand.background) ? "#17182c" : "white") + "} .slidev-layout:not(.cover):not(.center) h1 {color:" + brand.accent + "} </style>" : "";
  return slides.map((slide, i) => [
    "---", ...(i === 0 ? ["theme: default", "aspectRatio: 16/9", "download: false"] : []),
    "layout: " + (slide.section === "Opening" ? "cover" : slide.section === "Close" ? "center" : "default"),
    "section: " + slide.section, "---", "", "# " + literal(slide.title), "", literal(slide.body), "",
    ...slide.lines.map(line => "- " + literal(line)), "",
    ...(i === 0 && brand ? [
      ...(brand.name ? ["<div class=\"debrief-brand\">" + literal(brand.name) + "</div>"] : []),
      ...(brand.logo ? ['<img alt="Logo" style="position:absolute;top:28px;right:32px;max-width:162px;max-height:60px" src="' + brand.logo + '" />'] : []),
      "", style, "",
    ] : []),
  ].join("\n")).join("\n") + "\n";
}
