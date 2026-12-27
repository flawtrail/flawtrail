import type { Language } from "./document";

// Strings that appear inside rendered documents, per document language.

export const DOC_LABELS = {
  contents: { en: "Contents", nb: "Innhold" },
  page: { en: "Page", nb: "Side" },
  of: { en: "of", nb: "av" },
  figure: { en: "Figure", nb: "Figur" },
  table: { en: "Table", nb: "Tabell" },
  version: { en: "Version", nb: "Versjon" },
  date: { en: "Date", nb: "Dato" },
  author: { en: "Author", nb: "Forfatter" },
  reference: { en: "Reference", nb: "Referanse" },
  classification: { en: "Classification", nb: "Gradering" },
  status: { en: "Status", nb: "Status" },
  title: { en: "Title", nb: "Tittel" },
  approvedBy: { en: "Approved by", nb: "Godkjent av" },
  preparedFor: { en: "Prepared for", nb: "Utarbeidet for" },
  preparedBy: { en: "Prepared by", nb: "Utarbeidet av" },
  name: { en: "Name", nb: "Navn" },
  role: { en: "Role", nb: "Rolle" },
  signature: { en: "Signature", nb: "Signatur" },
  revisionHistory: { en: "Revision history", nb: "Revisjonshistorikk" },
  changes: { en: "Changes", nb: "Endringer" },
  noData: { en: "No data yet", nb: "Ingen data ennå" },
  keyTakeaways: { en: "Key takeaways", nb: "Hovedpunkter" },
  likelihood: { en: "Likelihood", nb: "Sannsynlighet" },
  impact: { en: "Impact", nb: "Konsekvens" },
  draft: { en: "Draft", nb: "Utkast" },
  // pentest reports
  severity: { en: "Severity", nb: "Alvorlighetsgrad" },
  critical: { en: "Critical", nb: "Kritisk" },
  high: { en: "High", nb: "Høy" },
  medium: { en: "Medium", nb: "Middels" },
  low: { en: "Low", nb: "Lav" },
  info: { en: "Informational", nb: "Informativ" },
  finding: { en: "Finding", nb: "Funn" },
  findings: { en: "Findings", nb: "Funn" },
  total: { en: "Total", nb: "Totalt" },
  cvss: { en: "CVSS", nb: "CVSS" },
  // the severity CVSS gives follows
  ratedHigher: { en: "Rated higher by the testers. CVSS alone gives", nb: "Vurdert høyere av testerne. CVSS alene gir" },
  ratedLower: { en: "Rated lower by the testers. CVSS alone gives", nb: "Vurdert lavere av testerne. CVSS alene gir" },
  cwe: { en: "CWE", nb: "CWE" },
  owasp: { en: "OWASP", nb: "OWASP" },
  system: { en: "System", nb: "System" },
  affected: { en: "Affected", nb: "Berørt" },
  description: { en: "Description", nb: "Beskrivelse" },
  stepsToReproduce: { en: "Steps to reproduce", nb: "Fremgangsmåte" },
  recommendation: { en: "Recommendation", nb: "Anbefaling" },
  references: { en: "References", nb: "Referanser" },
  evidence: { en: "Evidence", nb: "Bevis" },
  request: { en: "Request", nb: "Forespørsel" },
  response: { en: "Response", nb: "Respons" },
  scope: { en: "Scope", nb: "Omfang" },
  target: { en: "Target", nb: "Mål" },
  kind: { en: "Type", nb: "Type" },
  notes: { en: "Notes", nb: "Merknader" },
  inScope: { en: "In scope", nb: "Innenfor omfang" },
  outOfScope: { en: "Out of scope", nb: "Utenfor omfang" },
  retest: { en: "Retest", nb: "Retest" },
  result: { en: "Result", nb: "Resultat" },
  fixed: { en: "Fixed", nb: "Utbedret" },
  notFixed: { en: "Not fixed", nb: "Ikke utbedret" },
  testedOn: { en: "Tested", nb: "Testet" },
  remediation: { en: "Remediation", nb: "Utbedring" },
  dueDate: { en: "Due", nb: "Frist" },
  testPeriod: { en: "Test period", nb: "Testperiode" },
  team: { en: "Team", nb: "Team" },
  organisation: { en: "Organisation", nb: "Organisasjon" },
  rating: { en: "Rating", nb: "Vurdering" },
  meaning: { en: "Meaning", nb: "Betydning" },
  timeToFix: { en: "Time to fix", nb: "Frist for utbedring" },
  days: { en: "days", nb: "dager" },
  noFindings: { en: "No findings.", nb: "Ingen funn." },
  ref: { en: "Ref.", nb: "Ref." },
  vector: { en: "Vector", nb: "Vektor" },
  output: { en: "Output", nb: "Utdata" },
  by: { en: "by", nb: "av" },
  retested: { en: "Retested", nb: "Retestet" },
  noDeadline: { en: "No deadline", nb: "Ingen frist" },
  findingDetailsHere: { en: "Every finding appears here in full.", nb: "Alle funn vises her i sin helhet." },
  // attack paths
  outcome: { en: "Outcome", nb: "Resultat" },
  asAWhole: { en: "for the path as a whole", nb: "for angrepsveien som helhet" },
  attackPathsHere: { en: "Every attack path appears here, step by step.", nb: "Alle angrepsveier vises her, steg for steg." },
  noAttackPaths: { en: "No attack paths yet.", nb: "Ingen angrepsveier ennå." },
  // activity log
  time: { en: "Time", nb: "Tid" },
  who: { en: "Who", nb: "Hvem" },
  activity: { en: "Activity", nb: "Aktivitet" },
  from: { en: "from", nb: "fra" },
  timesIn: { en: "Times are in", nb: "Tidspunktene er i" },
  moreInLog: { en: "More entries in the log than are shown here:", nb: "Flere oppføringer i loggen enn det som vises her:" },
  // remediation statuses
  open: { en: "Open", nb: "Åpen" },
  inProgress: { en: "In progress", nb: "Under arbeid" },
  readyForRetest: { en: "Ready for retest", nb: "Klar for retest" },
  resolved: { en: "Resolved", nb: "Løst" },
  riskAccepted: { en: "Risk accepted", nb: "Risiko akseptert" },
  falsePositive: { en: "False positive", nb: "Falsk positiv" },
  // scope kinds
  scopeUrl: { en: "URL", nb: "URL" },
  scopeDomain: { en: "Domain", nb: "Domene" },
  scopeHost: { en: "Host", nb: "Vert" },
  scopeIpRange: { en: "IP range", nb: "IP-område" },
  scopeApi: { en: "API", nb: "API" },
  scopeMobileApp: { en: "Mobile app", nb: "Mobilapp" },
  scopeRepository: { en: "Repository", nb: "Kodelager" },
  scopeCloudAccount: { en: "Cloud account", nb: "Skykonto" },
  scopeOther: { en: "Other", nb: "Annet" },
  // what each severity means (severity scale)
  meaningCritical: {
    en: "Can be exploited now, with little effort, to take over systems or reach sensitive data at scale.",
    nb: "Kan utnyttes nå, med liten innsats, til å ta over systemer eller få tilgang til store mengder sensitive data.",
  },
  meaningHigh: {
    en: "Serious harm to confidentiality, integrity or availability, and exploitation is realistic.",
    nb: "Alvorlig skade på konfidensialitet, integritet eller tilgjengelighet, og utnyttelse er realistisk.",
  },
  meaningMedium: {
    en: "A real weakness that needs particular conditions to exploit, or whose impact is limited.",
    nb: "En reell svakhet som krever spesielle forutsetninger for å utnyttes, eller som har begrenset konsekvens.",
  },
  meaningLow: {
    en: "Little impact on its own. Fix it as part of normal maintenance.",
    nb: "Liten konsekvens alene. Rett det som del av normalt vedlikehold.",
  },
  meaningInfo: {
    en: "Not a vulnerability: an observation or a way to harden the system.",
    nb: "Ikke en sårbarhet: en observasjon eller en mulighet for herding.",
  },
} as const satisfies Record<string, Record<Language, string>>;

export type DocLabelKey = keyof typeof DOC_LABELS;

export function docLabel(key: DocLabelKey, lang: Language | string | undefined): string {
  const row = DOC_LABELS[key];
  return (row as Record<string, string>)[lang ?? "en"] ?? row.en;
}

export function makeLabeler(lang: Language | string | undefined) {
  return (key: DocLabelKey) => docLabel(key, lang);
}

/**
 * The time zone to write a date in. A day somebody picked is kept as midnight
 * UTC, and is that day everywhere: west of Greenwich it would be the evening
 * before. Undefined for a moment, which has a time in the reader's own zone.
 */
export const dayZone = (d: Date): "UTC" | undefined => (d.getTime() % 86_400_000 === 0 ? "UTC" : undefined);

const LOCALES: Record<string, string> = { en: "en-GB", nb: "nb-NO" };

export function formatDocDate(value: string | Date | null | undefined, lang: string | undefined, style: "long" | "short" | "iso" = "long"): string {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  if (style === "iso") return d.toISOString().slice(0, 10);
  const locale = LOCALES[lang ?? "en"] ?? "en-GB";
  const timeZone = dayZone(d);
  return style === "short"
    ? d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric", timeZone })
    : d.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric", timeZone });
}
