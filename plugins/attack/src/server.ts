import { definePlugin, type FindingDetail, type FindingSummary, type Flawtrail } from "@flawtrail/plugin-kit";
import { countOf, cover, uncovered, type Column, type Covered } from "./cover.ts";
import { layer } from "./layer.ts";
import { LIST, nameOf, pageOf, search, TACTICS } from "./list.ts";
import { inOrder, KEY, marksFor, readMarks, type Mark } from "./marks.ts";
import { NOTICE } from "./notice.ts";
import { suggest, type Suggestion } from "./suggest.ts";

/** What the screen on a finding shows. */
export interface OnFinding {
  chosen: Mark[];
  suggestions: Suggestion[];
  mayChoose: boolean;
}
/** What the screen on an engagement shows. */
export interface Overview {
  columns: Column[];
  uncovered: string[];
  techniques: number;
  /** Findings with a technique, and all that count. */
  covered: number;
  total: number;
  /** The ones without, the most severe first. */
  without: Covered[];
  mayChoose: boolean;
}

const at = (finding: string) => ({ finding });
const marksOf = async (flawtrail: Flawtrail, finding: string) => readMarks(await flawtrail.storage.get(KEY, at(finding)));
/** The plugin has read:drafts, so a finding without a state is somebody's who only sees released ones. */
const seesAll = (f: FindingSummary) => f.state !== null;

const onFinding = (f: FindingDetail, chosen: Mark[]): OnFinding => ({ chosen, suggestions: f.canEdit ? suggest(f, chosen) : [], mayChoose: f.canEdit });

const store = (flawtrail: Flawtrail, finding: string, marks: Mark[]) => (marks.length ? flawtrail.storage.set(KEY, marks, at(finding)) : flawtrail.storage.delete(KEY, at(finding)));

const RANK = ["critical", "high", "medium", "low", "info"];
/** Not what still waits in triage, and not what turned out to be nothing. */
const counts = (f: FindingSummary) => f.state !== "triage" && f.state !== "dismissed" && f.status !== "false_positive";

/** Values that `storage.list` gives at most. */
const LISTED = 5_000;
async function read(flawtrail: Flawtrail, engagementId: string) {
  const findings: FindingSummary[] = [];
  let after: string | null = null;
  do {
    const page = await flawtrail.findings.list({ engagementId, limit: 200, after: after ?? undefined });
    findings.push(...page.items.filter(counts));
    after = page.next;
  } while (after);
  findings.sort((a, b) => RANK.indexOf(a.severity) - RANK.indexOf(b.severity) || (a.ref ?? "").localeCompare(b.ref ?? ""));

  const stored = await flawtrail.storage.list(KEY);
  const marks = new Map(stored.filter((s) => s.key === KEY && s.finding).map((s) => [s.finding!, readMarks(s.value)]));
  // The oldest aren't in there when there are more, so those are asked for one by one.
  if (stored.length >= LISTED) for (const f of findings.filter((x) => !marks.has(x.id)).slice(0, 150)) marks.set(f.id, await marksOf(flawtrail, f.id));

  const all = findings.map((f) => ({ finding: { id: f.id, ref: f.ref, title: f.title, severity: f.severity } satisfies Covered, marks: marks.get(f.id) ?? [] }));
  return { columns: cover(all), all };
}

async function makeLayer(flawtrail: Flawtrail, engagementId: string) {
  const [engagement, { columns }] = await Promise.all([flawtrail.engagements.get(engagementId), read(flawtrail, engagementId)]);
  if (!columns.length) throw new Error("No finding here has a technique yet. Choose them on the findings first.");
  return { name: `${engagement.code} ATT&CK layer`, text: layer(engagement, columns) };
}

const short = (m: Mark) => ({ id: m.id, name: m.name, tactics: m.tactics.map((t) => t.name) });

export default definePlugin({
  panels: {
    // For whoever only sees released findings. The team has the screen, which says the same.
    async techniques({ findingId }, flawtrail) {
      const f = await flawtrail.findings.get(findingId!);
      const marks = seesAll(f) ? [] : inOrder(await marksOf(flawtrail, f.id));
      if (!marks.length) return null;
      return {
        blocks: [
          { type: "list", items: marks.map((m) => ({ text: `${m.id} ${m.name}`, detail: m.tactics.map((t) => t.name).join(", "), href: m.url })) },
          { type: "text", text: `What an attacker could use this for, in the terms of MITRE ATT&CK. ${NOTICE}` },
        ],
      };
    },
  },

  calls: {
    async show({ findingId }, flawtrail): Promise<OnFinding> {
      const f = await flawtrail.findings.get(findingId!);
      return onFinding(f, inOrder(await marksOf(flawtrail, f.id)));
    },
    async change({ findingId, input }, flawtrail): Promise<OnFinding> {
      const { add, remove } = (input ?? {}) as { add?: unknown; remove?: unknown };
      const f = await flawtrail.findings.get(findingId!);
      const before = await marksOf(flawtrail, f.id);
      const marks = marksFor([...before.map((m) => m.id).filter((id) => id !== remove), ...(typeof add === "string" ? [add] : [])], before);
      await store(flawtrail, f.id, marks);
      return onFinding(f, marks);
    },
    async overview({ engagementId }, flawtrail): Promise<Overview> {
      const { columns, all } = await read(flawtrail, engagementId!);
      const without = all.filter((x) => !x.marks.length).map((x) => x.finding);
      const { canEdit } = without[0] ? await flawtrail.findings.get(without[0].id) : { canEdit: false };
      return { columns, uncovered: uncovered(columns), techniques: countOf(columns), covered: all.length - without.length, total: all.length, without: canEdit ? without : [], mayChoose: canEdit };
    },
    layer: ({ engagementId }, flawtrail) => makeLayer(flawtrail, engagementId!),
  },

  exporters: {
    async navigator({ engagementId }, flawtrail) {
      const { name, text } = await makeLayer(flawtrail, engagementId);
      return { fileName: name, files: [{ path: "layer.json", text }] };
    },
  },

  tools: {
    async read_finding({ finding }, flawtrail) {
      const f = await flawtrail.findings.get(String(finding));
      const marks = inOrder(await marksOf(flawtrail, f.id));
      return { techniques: marks.map(short), suggestions: suggest(f, marks), attack_version: LIST.version };
    },
    search_techniques({ words = "", tactic }) {
      const place = TACTICS.findIndex((t) => t.name === tactic);
      if (!words && place < 0) throw new Error("Give some words, a tactic or both.");
      const found = search(String(words), place < 0 ? undefined : place);
      return {
        techniques: found.slice(0, 25).map((t) => ({ id: t.id, name: nameOf(t), tactics: t.tactics.map((i) => TACTICS[i]!.name), about: t.about, page: pageOf(t.id) })),
        more: Math.max(0, found.length - 25),
        attack_version: LIST.version,
      };
    },
    async set_techniques({ finding, techniques }, flawtrail) {
      if (!Array.isArray(techniques)) throw new Error("Give techniques. An empty list takes all of them off the finding.");
      const id = String(finding);
      const marks = marksFor(techniques, await marksOf(flawtrail, id));
      await store(flawtrail, id, marks);
      return { techniques: marks.map(short) };
    },
  },
});
