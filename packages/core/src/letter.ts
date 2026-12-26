import { z } from "zod";
import { b, h, p, table } from "./build";
import { defaultMeta, type DocNode, type DocumentMeta, type Language } from "./document";
import { formatDocDate, makeLabeler } from "./labels";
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

const TEXTS = {
  en: {
    heading: (what: string) => `Confirmation of ${what}`,
    what: { test: "a penetration test", code_review: "a code review", red_team: "a red team exercise", bug_bounty: "a security test", retest: "a retest" },
    intro: (from: string, what: string, customer: string) =>
      `${from} has carried out ${what}${customer ? ` for ${customer}` : ""}. This letter says what was tested and how it went. It leaves out the details, so that it can be shown to others.`,
    test: "The test",
    systems: "Tested",
    when: "When",
    period: (from: string, to: string) => (from && to && from !== to ? `${from} to ${to}` : from || to),
    report: "Report",
    version: (version: string, date: string) => `Version ${version}, delivered ${date}`,
    result: "Result",
    found: "Found",
    fixed: "Fixed",
    open: "Open",
    nothing: "The test found nothing to report.",
    numbers: (n: number, fixed: number) => {
      const has = n === 1 ? "The test led to one finding." : `The test led to ${n} findings.`;
      if (!fixed) return `${has} ${n === 1 ? "It is" : "All of them are"} open.`;
      if (fixed === n) return `${has} ${n === 1 ? "It is fixed, and we have tested the fix." : "All of them are fixed, and we have tested every fix."}`;
      return `${has} ${fixed} ${fixed === 1 ? "is fixed, and we have tested the fix" : "are fixed, and we have tested every fix"}. ${n - fixed} ${n - fixed === 1 ? "is" : "are"} open.`;
    },
    accepted: (n: number) => (n === 1 ? "For one of the open ones, the risk has been accepted." : `For ${n} of the open ones, the risk has been accepted.`),
    asOf: (date: string) => `This is how it stood on ${date}.`,
    inReport: "What was found, and how to fix it, is in the report.",
    limits: "A security test shows what could be found in the time and with the access the testers had. It is no promise that there is nothing else, and it says nothing about what has changed since.",
  },
  nb: {
    heading: (what: string) => `Bekreftelse på ${what}`,
    what: { test: "penetrasjonstest", code_review: "kodegjennomgang", red_team: "red team-øvelse", bug_bounty: "sikkerhetstest", retest: "retest" },
    intro: (from: string, what: string, customer: string) =>
      `${from} har gjennomført en ${what}${customer ? ` for ${customer}` : ""}. Dette brevet sier hva som ble testet, og hvordan det gikk. Detaljene er utelatt, slik at brevet kan vises til andre.`,
    test: "Testen",
    systems: "Testet",
    when: "Når",
    period: (from: string, to: string) => (from && to && from !== to ? `${from} til ${to}` : from || to),
    report: "Rapport",
    version: (version: string, date: string) => `Versjon ${version}, levert ${date}`,
    result: "Resultat",
    found: "Funnet",
    fixed: "Utbedret",
    open: "Åpne",
    nothing: "Testen avdekket ingenting å rapportere.",
    numbers: (n: number, fixed: number) => {
      const has = n === 1 ? "Testen ga ett funn." : `Testen ga ${n} funn.`;
      if (!fixed) return `${has} ${n === 1 ? "Det er åpent." : "Alle er åpne."}`;
      if (fixed === n) return `${has} ${n === 1 ? "Det er utbedret, og vi har testet utbedringen." : "Alle er utbedret, og vi har testet hver utbedring."}`;
      return `${has} ${fixed} er utbedret, og vi har testet ${fixed === 1 ? "utbedringen" : "hver utbedring"}. ${n - fixed} er ${n - fixed === 1 ? "åpent" : "åpne"}.`;
    },
    accepted: (n: number) => (n === 1 ? "For ett av de åpne er risikoen akseptert." : `For ${n} av de åpne er risikoen akseptert.`),
    asOf: (date: string) => `Slik var det ${date}.`,
    inReport: "Hva som ble funnet, og hvordan det utbedres, står i rapporten.",
    limits: "En sikkerhetstest viser hva som kunne finnes i løpet av den tiden og med den tilgangen testerne hadde. Den er ingen garanti for at det ikke finnes noe mer, og sier ingenting om det som er endret siden.",
  },
} satisfies Record<Language, unknown>;

export function letterTotals(counts: LetterSource["counts"]) {
  const all = SEVERITIES.map((s) => counts[s]);
  const sum = (k: "found" | "fixed" | "accepted") => all.reduce((n, c) => n + c[k], 0);
  return { found: sum("found"), fixed: sum("fixed"), accepted: sum("accepted") };
}

/** The letter as a document, to be laid out like a report. */
export function composeLetter(s: LetterSource, choices: LetterChoices): { content: DocNode; meta: DocumentMeta } {
  const t = TEXTS[s.language];
  const label = makeLabeler(s.language);
  const day = (d: string) => formatDocDate(d, s.language);
  const what = (t.what as Record<string, string>)[s.type] ?? t.what.test;
  const total = letterTotals(s.counts);
  const to = choices.to || s.customer;
  const facts: [string, string][] = [
    [t.test, `${s.title} (${s.code})`],
    [t.systems, s.systems.join(", ")],
    [t.when, t.period(day(s.start), day(s.end))],
    [t.report, t.version(s.report.version, day(s.report.date))],
  ];
  const result: DocNode[] = !choices.counts
    ? [p(t.inReport)]
    : !total.found
      ? [p(t.nothing)]
      : [
          p([t.numbers(total.found, total.fixed), ...(total.accepted ? [t.accepted(total.accepted)] : []), t.asOf(day(s.today))].join(" ")),
          table([
            [label("severity"), t.found, t.fixed, t.open],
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
        h(1, t.heading(what)),
        p(t.intro(s.from, what, s.customer)),
        table(facts.filter(([, value]) => value).map(([name, value]) => [name, value]), false),
        h(2, t.result),
        ...result,
        ...choices.note.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).map((x) => p(x)),
        p(t.limits),
        p(...(s.lead ? [b(s.lead), { type: "hardBreak" }] : []), s.from),
      ],
    },
    meta: defaultMeta({ title: t.heading(what), reference: s.code, author: s.from, customer: s.customer, date: s.today, language: s.language, status: "final" }),
  };
}

/**
 * The look of a report for a letter: its colours, typefaces, margins and logo.
 * What belongs to a report stays out of it: the cover, the contents, chapters on
 * pages of their own, the classification, and what the theme draws with code.
 */
export function letterTokens(t: ThemeTokens): ThemeTokens {
  return {
    ...t,
    typography: { ...t.typography, numberedHeadings: false },
    page: { ...t.page, orientation: "portrait", h1NewPage: false },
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
