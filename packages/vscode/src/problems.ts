// What the kit's check says, as problems at a file and a line.

export interface Place {
  file: string;
  line?: number;
  column?: number;
  message: string;
}
/** What `check --json` answers for one theme. */
export interface Check {
  theme: string;
  problems: Place[];
  notes: Place[];
  visual?: { findings: PageFinding[]; reports: { report: string; pages: number; sheets: string[] }[] };
}
export interface PageFinding {
  kind: string;
  page?: number;
  element?: string;
  /** templates/cover.vue:12 */
  from?: string;
  message: string;
  fix: string;
  unsure?: true;
  report: string;
  times: number;
}

export interface Problem {
  file: string;
  /** Both counted from 0. */
  line: number;
  column: number;
  message: string;
  level: "error" | "warning" | "information";
  kind?: string;
}

/** What can't be placed belongs to the theme as a whole. */
const WHOLE = "theme.json";
const at = ({ file, line, column }: { file?: string; line?: number; column?: number }) => ({ file: file || WHOLE, line: Math.max(0, (line ?? 1) - 1), column: Math.max(0, (column ?? 1) - 1) });

/** What keeps the theme from working, and what does nothing. */
export const problemsOf = ({ problems, notes }: Check): Problem[] => [
  ...problems.map((p) => ({ ...at(p), message: p.message, level: "error" as const })),
  ...notes.map((p) => ({ ...at(p), message: p.message, level: "information" as const })),
];

/** What was found on the pages. */
export const pageProblemsOf = ({ visual }: Check): Problem[] =>
  (visual?.findings ?? []).map((f) => {
    const [, file, line] = /^(.+):(\d+)$/.exec(f.from ?? "") ?? [];
    const where = [f.page ? `Page ${f.page} of ${f.report}` : f.report, f.times > 1 && `and ${f.times - 1} more`].filter(Boolean).join(", ");
    return { ...at({ file, line: line ? Number(line) : undefined }), message: [f.element, f.message, f.fix, `(${where})`].filter(Boolean).join(" "), level: f.unsure ? ("information" as const) : ("warning" as const), kind: f.kind };
  });

/** One line about what was found on the pages. */
export function summary({ theme, visual }: Check): string {
  const wrong = visual?.findings.filter((f) => !f.unsure).length ?? 0;
  const unsure = (visual?.findings.length ?? 0) - wrong;
  const pages = visual?.reports.reduce((n, r) => n + r.pages, 0) ?? 0;
  return [
    wrong ? `${theme}: ${wrong} ${wrong === 1 ? "thing" : "things"} to put right on ${pages} pages.` : `${theme}: nothing wrong was found on ${pages} pages.`,
    unsure && `Look at ${unsure} more yourself.`,
  ].filter(Boolean).join(" ");
}

/** "3 of 10: 5-en, 9 pages" */
export function progressOf(line: string): { message: string; done: number; of: number } | undefined {
  const [, done, of] = /^\s*(\d+) of (\d+): /.exec(line) ?? [];
  return done && of ? { message: line.trim(), done: Number(done), of: Number(of) } : undefined;
}
