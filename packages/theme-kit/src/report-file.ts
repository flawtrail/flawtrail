import { readFile, realpath } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { CRITICALITIES, REMEDIATION_STATUSES, SCOPE_KINDS, SEVERITIES, DEFAULT_SLA_DAYS, build, defaultMeta, findingRef, languageSchema, markdownToDoc, sampleSectionsOf, scoreCvss, severityFromScore, sectionRoleSchema, type CvssVersion, type DocNode, type DocumentMeta, type ReportData, type ReportSectionInput } from "@flawtrail/core";
import { jsonLine } from "@flawtrail/plugin-kit/json-line";
import { assetType } from "@flawtrail/plugin-kit/theme";
import { z } from "zod";
import { Problem, place } from "./say";

// A report of one's own to look at a theme with, written by hand or by an agent: only
// what somebody would write. Never a real one: what it says ends up in pictures and PDFs.

const line = (max = 300) => z.string().max(max);
const day = z.string().regex(/^\d{4}-\d\d-\d\d$/, "Write a date as 2026-12-31");
const markdown = z.string().max(100_000).describe("Markdown");

const evidenceSchema = z.strictObject({
  caption: line().default(""),
  picture: line(200).optional().describe("A PNG, JPEG, WebP, GIF or SVG file beside this one, or in a folder there"),
  request: markdown.optional().describe("A raw HTTP request"),
  response: markdown.optional().describe("What the server answered"),
  output: markdown.optional().describe("What a tool or a terminal said"),
});

const findingSchema = z.strictObject({
  title: z.string().min(1).max(300),
  severity: z.enum(SEVERITIES).optional().describe("Left out: the one of its CVSS score, or else info"),
  cvss: line(300).default("").describe("The vector: CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"),
  cwe: line(10).default("").describe("The number: 89"),
  owasp: line(20).default("").describe("A03:2021"),
  system: line().default(""),
  affected: z.array(line(500)).max(500).default([]),
  description: markdown.default(""),
  impact: markdown.default(""),
  steps: markdown.default(""),
  recommendation: markdown.default(""),
  references: z.array(line(1000)).max(50).default([]),
  evidence: z.array(evidenceSchema).max(20).default([]),
  status: z.enum(REMEDIATION_STATUSES).optional(),
  retest: z.strictObject({ result: z.enum(["passed", "failed"]), date: day, note: markdown.default(""), tester: line().default("") }).optional(),
});

const sectionSchema = z.strictObject({
  title: z.string().min(1).max(300),
  role: sectionRoleSchema.default("").describe("What it is, whatever it is called: a theme can print it in its own way"),
  content: z
    .array(z.union([markdown, z.strictObject({ component: line(60), properties: z.record(z.string(), z.unknown()).default({}) })]))
    .max(200)
    .default([])
    .describe('Markdown, and components such as { "component": "findings-table" }. finding-details prints every finding'),
});

export const reportFileSchema = z.strictObject({
  $schema: z.string().optional(),
  title: z.string().min(1).max(300),
  subtitle: line(500).default(""),
  language: languageSchema.default("en"),
  customer: line(200).default(""),
  author: line(200).default(""),
  reference: line(80).default(""),
  version: line(40).default("1.0"),
  date: day.default("2026-12-11"),
  label: line(60).default("").describe("The key of a classification in the theme: confidential"),
  type: line().default("").describe("Web application penetration test"),
  startDate: day.optional(),
  endDate: day.optional(),
  team: z.array(z.strictObject({ name: line(), role: line().default(""), organisation: line().default("") })).max(50).default([]),
  systems: z.array(z.strictObject({ key: line(20), name: line(), criticality: z.enum(CRITICALITIES).default("medium"), owner: line().default("") })).max(200).default([]),
  scope: z.array(z.strictObject({ kind: z.enum(SCOPE_KINDS).default("url"), value: line(500), notes: line(1000).default(""), inScope: z.boolean().default(true), system: line().default("") })).max(500).default([]),
  findings: z.array(findingSchema).max(500).default([]),
  attackPaths: z
    .array(z.strictObject({ title: line(), severity: z.enum(SEVERITIES).default("high"), outcome: line(1000).default(""), steps: z.array(z.strictObject({ title: line().default(""), text: line(2000).default(""), finding: z.number().int().min(1).optional().describe("Its place in the list of findings, from 1") })).max(30) }))
    .max(20)
    .default([]),
  sections: z.array(sectionSchema).max(60).optional().describe("Left out: a summary, the scope, the findings and the ratings"),
});
export type ReportFile = z.input<typeof reportFileSchema>;

export interface OwnReport {
  meta: DocumentMeta;
  data: ReportData;
  sections: ReportSectionInput[];
  pictures: Map<string, { type: string; data: Buffer }>;
}

const MAX_PICTURE = 20 * 1024 * 1024;

/** Reads a report file. Its mistakes are said with their line. */
export async function readReportFile(path: string): Promise<OwnReport> {
  const text = await readFile(path, "utf8").catch(() => {
    throw new Problem(`There is no ${path}.`);
  });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Problem(`${path} isn't valid JSON: ${(e as Error).message}`);
  }
  const r = reportFileSchema.safeParse(json);
  if (!r.success) throw new Problem([`${path} isn't a report file:`, ...r.error.issues.slice(0, 10).map((i) => `  ${place({ file: path, line: jsonLine(text, i.path) })}  ${i.path.join(".")}: ${i.message}`)].join("\n"));
  return asReport(r.data, dirname(resolve(path)));
}

/** The same from a program. */
export const reportOf = (said: ReportFile): Promise<OwnReport> => asReport(reportFileSchema.parse(said), ".");

async function asReport(f: z.output<typeof reportFileSchema>, folder: string): Promise<OwnReport> {
  const pictures: OwnReport["pictures"] = new Map();
  /** A file beside the report, and nothing outside its folder. */
  const picture = async (name: string): Promise<string> => {
    const [root, at] = await Promise.all([realpath(folder), realpath(resolve(folder, name)).catch(() => "")]);
    const inside = at && relative(root, at);
    if (!inside || inside.startsWith("..") || resolve(root, inside) !== at || !at.startsWith(root + (root.endsWith(sep) ? "" : sep))) throw new Problem(`The picture ${name} isn't in ${join(folder)}.`);
    const data = await readFile(at);
    const type = assetType(data);
    if (!type?.startsWith("image/") || data.length > MAX_PICTURE) throw new Problem(`${name} isn't a picture of at most ${MAX_PICTURE / 1024 / 1024} MB that Flawtrail can show.`);
    const id = `report-${pictures.size + 1}`;
    pictures.set(id, { type, data });
    return id;
  };
  const md = (s: string): DocNode | null => markdownToDoc(s, { full: true });

  const findings: ReportData["findings"] = [];
  for (const [i, x] of f.findings.entries()) {
    const score = x.cvss ? scoreCvss(x.cvss) : null;
    if (x.cvss && !score) throw new Problem(`Finding ${i + 1}, ${x.title}: its CVSS vector isn't valid.`);
    const evidence: ReportData["findings"][number]["evidence"] = [];
    for (const [n, e] of x.evidence.entries())
      evidence.push({
        id: `own-${i + 1}-${n + 1}`, caption: e.caption,
        kind: e.picture ? "image" : e.request || e.response ? "http" : "text",
        assetId: e.picture ? await picture(e.picture) : null,
        request: e.request ?? "", response: e.response ?? "", body: e.output ?? "",
      });
    findings.push({
      id: `own-${i + 1}`, ref: findingRef(i + 1), number: i + 1, title: x.title,
      severity: x.severity ?? severityFromScore(score?.score) ?? "info",
      cvss: score && { version: (x.cvss.startsWith("CVSS:4.0/") ? "4.0" : "3.1") as CvssVersion, vector: x.cvss, score: score.score },
      cwe: x.cwe, owasp: x.owasp, system: x.system, affected: x.affected, references: x.references,
      description: md(x.description), impact: md(x.impact), steps: md(x.steps), recommendation: md(x.recommendation),
      evidence,
      status: x.status ?? null,
      retest: x.retest ? { ...x.retest, note: md(x.retest.note) } : null,
    });
  }
  const data: ReportData = {
    engagement: { code: f.reference, title: f.title, type: f.type, startDate: f.startDate ?? f.date, endDate: f.endDate ?? f.date, vendor: "", lead: f.team[0]?.name ?? "", customer: f.customer },
    team: f.team, systems: f.systems, scope: f.scope, findings,
    attackPaths: f.attackPaths.map((a, i) => ({ ...a, id: `own-path-${i + 1}`, steps: a.steps.map(({ finding, ...s }) => ({ ...s, findingId: finding ? (findings[finding - 1]?.id ?? null) : null })) })),
    sla: DEFAULT_SLA_DAYS,
  };
  return {
    data,
    meta: defaultMeta({ title: f.title, subtitle: f.subtitle || f.type, reference: f.reference, versionLabel: f.version, author: f.author, customer: f.customer, date: f.date, label: f.label, language: f.language }),
    sections: f.sections?.map((s, i) => ({ id: `own-${i + 1}`, title: s.title, role: s.role, content: build.doc(...s.content.flatMap((c) => (typeof c === "string" ? (md(c)?.content ?? []) : [build.cmp(c.component, c.properties)]))) })) ?? sampleSectionsOf(data, f.language),
    pictures,
  };
}
