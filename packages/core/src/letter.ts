import { z } from "zod";
import { b, h, p, table } from "./build";
import { defaultMeta, type DocNode, type DocumentMeta, type Language } from "./document";
import { formatDocDate, makeLabeler, reportText, type ReportText } from "./labels";
import { SEVERITIES, type Severity } from "./security/severity";
import type { ThemeTokens } from "./theme";

// The customer letter: a page or two that says what was tested, when, and how
// many findings are fixed. The customer can show it to their own customers, who
// ask for a pentest and shouldn't get the report. So it has no titles, addresses
// or details of findings, and nothing here is handed any.

/** What the team chooses for one letter. */
export const letterChoicesSchema = z.object({
  /** Who it is addressed to, when that isn't the customer. */
  to: z.string().trim().max(200).default(""),
  /** The numbers per severity. Without them it says that there is a report. */
  counts: z.boolean().default(true),
  /** Something to add, in the team's own words. */
  note: z.string().trim().max(2000).default(""),
});
export type LetterChoices = z.infer<typeof letterChoicesSchema>;

export interface LetterSource {
  code: string;
  title: string;
  /** The kind of engagement (web_app, code_review …). */
  type: string;
  language: Language;
  /** Who tested, and for whom ("" when they tested their own). */
  from: string;
  customer: string;
  lead: string;
  systems: string[];
  /** Days, as in 2026-12-26. "" when nobody has set it. */
  start: string;
  end: string;
  /** The report that was delivered last. */
  report: { version: string; date: string };
  /** Released findings. `fixed` passed a retest. `accepted` are open, and somebody accepted the risk. */
  counts: Record<Severity, { found: number; fixed: number; accepted: number }>;
  today: string;
}

/** What was done, by the kind of engagement. The others are a penetration test. */
const DONE: Record<string, "codeReview" | "redTeam" | "securityTest" | "retest"> = { code_review: "codeReview", red_team: "redTeam", bug_bounty: "securityTest", retest: "retest" };

export function letterTotals(counts: LetterSource["counts"]) {
  const all = SEVERITIES.map((s) => counts[s]);
  const sum = (k: "found" | "fixed" | "accepted") => all.reduce((n, c) => n + c[k], 0);
  return { found: sum("found"), fixed: sum("fixed"), accepted: sum("accepted") };
}

type LetterText = ReportText extends infer K ? (K extends `letter.${infer Name}` ? Name : never) : never;

/** How many findings there are, and what has become of them. */
function numbers(t: (key: LetterText, values?: Record<string, number>) => string, { found, fixed, accepted }: ReturnType<typeof letterTotals>): string[] {
  const open = found - fixed;
  return [
    found === 1 ? t("oneFinding") : t("findings", { count: found }),
    ...(!fixed
      ? [t(found === 1 ? "itIsOpen" : "allOpen")]
      : !open
        ? [t(found === 1 ? "itIsFixed" : "allFixed")]
        : [t("someFixed", { count: fixed }), t("someOpen", { count: open })]),
    ...(accepted === 1 ? [t("acceptedOne")] : accepted ? [t("accepted", { count: accepted })] : []),
  ];
}

/** The letter as a document, to be laid out like a report. */
export function composeLetter(s: LetterSource, choices: LetterChoices): { content: DocNode; meta: DocumentMeta } {
  const t = (key: LetterText, values?: Record<string, string | number>) => reportText(s.language, `letter.${key}` as ReportText, values);
  const label = makeLabeler(s.language);
  const day = (d: string) => formatDocDate(d, s.language);
  const what = DONE[s.type] ?? "test";
  const total = letterTotals(s.counts);
  const to = choices.to || s.customer;
  const [from, until] = [day(s.start), day(s.end)];
  const facts: [string, string][] = [
    [t("test"), `${s.title} (${s.code})`],
    [t("systems"), s.systems.join(", ")],
    [t("when"), from && until && from !== until ? t("period", { from, to: until }) : from || until],
    [t("report"), t("version", { version: s.report.version, date: day(s.report.date) })],
  ];
  const result: DocNode[] = !choices.counts
    ? [p(t("inReport"))]
    : !total.found
      ? [p(t("nothing"))]
      : [
          p([...numbers(t, total), t("asOf", { date: day(s.today) })].join(" ")),
          table([
            [label("severity"), t("found"), t("fixed"), t("open")],
            ...SEVERITIES.map((k) => [label(k), s.counts[k].found, s.counts[k].fixed, s.counts[k].found - s.counts[k].fixed].map(String)),
            [label("total"), total.found, total.fixed, total.found - total.fixed].map(String),
          ]),
        ];
  return {
    content: {
      type: "doc",
      content: [
        ...(to ? [p(b(to))] : []),
        p(day(s.today)),
        h(1, t(`heading.${what}`)),
        p(`${t(`${s.customer ? "doneFor" : "done"}.${what}`, { from: s.from, customer: s.customer })} ${t("about")}`),
        table(facts.filter(([, value]) => value).map(([name, value]) => [name, value]), false),
        h(2, t("result")),
        ...result,
        ...choices.note.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).map((x) => p(x)),
        p(t("limits")),
        p(...(s.lead ? [b(s.lead), { type: "hardBreak" }] : []), s.from),
      ],
    },
    meta: defaultMeta({ title: t(`heading.${what}`), reference: s.code, author: s.from, customer: s.customer, date: s.today, language: s.language, status: "final" }),
  };
}

/**
 * The look of a report for a letter: its colours, typefaces, margins and logo.
 * What belongs to a report stays out of it: the cover, the contents, chapters on
 * pages of their own, the classification, and what the theme draws with code.
 */
export function letterTokens(t: ThemeTokens): ThemeTokens {
  const { margins } = t.page;
  return {
    ...t,
    typography: { ...t.typography, numberedHeadings: false },
    // A wide margin is for what the theme draws there.
    page: { ...t.page, orientation: "portrait", h1NewPage: false, margins: t.code ? { ...margins, left: Math.min(margins.left, 28) } : margins },
    cover: { ...t.cover, enabled: false },
    toc: { ...t.toc, enabled: false },
    header: { ...t.header, enabled: true, left: t.identity.logo ? "" : "{author}", center: "", right: "", showLogo: true },
    footer: { ...t.footer, enabled: true, left: "{reference}", center: "", right: "{page} / {pages}", showLogo: false },
    watermark: { ...t.watermark, enabled: false },
    findingFields: [],
    code: null,
    settings: {},
  };
}
