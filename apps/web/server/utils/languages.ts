import type { H3Event } from "h3";
import { AREAS, languageName, loadedLanguages, matchLanguage, SOURCE, textsOf, wantedLanguages, type Area } from "@flawtrail/i18n";
import { flatten, percent, progress } from "@flawtrail/i18n/check";

// Which languages there are, and which one somebody gets. A language is a folder in
// /locales, so what can be chosen follows from how much of it is translated.

/**
 * How much has to be translated before a language is offered, in percent. A report has no
 * place for a sentence in another language, so there it is all of it. For Flawtrail
 * itself it is four texts in five: what is in English is then the exception on a page,
 * and a language isn't gone again each time a new version brings new texts. What somebody
 * has already, they keep below that too. The development server offers everything, so
 * that whoever translates sees their work.
 */
export const OFFERED_FROM = import.meta.dev ? { app: 0, reports: 0 } : { app: 80, reports: 100 };

export interface LanguageState {
  code: string;
  /** What the language calls itself. */
  name: string;
  /** How much of Flawtrail is translated, and how much of the fixed texts in reports. In percent. */
  app: number;
  reports: number;
}

const share = (code: string, areas: Area[]) =>
  percent(areas.map((a) => progress(code, flatten(textsOf(SOURCE, a) ?? {}), flatten(textsOf(code, a) ?? {}))).reduce((a, b) => ({ texts: a.texts + b.texts, translated: a.translated + b.translated })));

let known: LanguageState[] | null = null;
/** All there are, English first. */
export function languages(): LanguageState[] {
  known ??= loadedLanguages()
    .map((code) => ({ code, name: languageName(code), app: share(code, (Object.keys(AREAS) as Area[]).filter((a) => a !== "reports")), reports: share(code, ["reports"]) }))
    .sort((a, b) => Number(b.code === SOURCE) - Number(a.code === SOURCE) || a.name.localeCompare(b.name));
  return known;
}

export const reportLanguages = (): string[] => languages().filter((l) => l.reports >= OFFERED_FROM.reports).map((l) => l.code);
export const appLanguages = (): string[] => languages().filter((l) => l.app >= OFFERED_FROM.app).map((l) => l.code);

/** `now` is what it is in already: that stays possible when a new version brought texts nobody has translated yet. */
function check(code: string, offered: string[], now: string | null | undefined, what: "reports" | "app"): void {
  if (code === now || offered.includes(code)) return;
  const l = languages().find((x) => x.code === code);
  throw l ? sayError(409, "language.notReady", { language: l.name, percent: l[what] }) : sayError(400, "language.unknown");
}
export const checkReportLanguage = (code: string, now?: string | null): void => check(code, reportLanguages(), now, "reports");
export const checkAppLanguage = (code: string, now?: string | null): void => check(code, appLanguages(), now, "app");

/** The language this request is answered in: the one they chose, or else the organisation's. Before anybody has signed in, what their browser asks for. */
export async function languageOf(event: H3Event): Promise<string> {
  const chosen = await chosenLanguage(event);
  const there = (code: string | null | undefined) => (code && languages().some((l) => l.code === code) ? code : null);
  if (there(chosen)) return chosen!;
  if (!(await resolveSessionUser(event))) {
    for (const wanted of wantedLanguages(getRequestHeader(event, "accept-language"))) {
      const match = matchLanguage(wanted, appLanguages());
      if (match) return match;
    }
  }
  const org = await prisma.orgSettings.findUnique({ where: { id: "org" }, select: { appLanguage: true } });
  return there(org?.appLanguage) ?? SOURCE;
}
