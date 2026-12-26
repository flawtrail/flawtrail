import { definePlugin, type Flawtrail } from "@flawtrail/plugin-kit";
import { collect, connect, type Fetched, type Loose } from "./collect.ts";
import { readKept, settle } from "./kept.ts";
import { panels } from "./panels.ts";
import { type PlatformId, PLATFORMS } from "./platform.ts";
import { choiceOf, counts, nameOfReport, reviews, tools } from "./tools.ts";
import { checked, fold, type Item, standing, theySay, type Tone, turn } from "./turn.ts";
import { type Severity, SEVERITIES, sum } from "./words.ts";

// Everything about one's own bug bounty reports. An engagement belongs to a
// programme, and a finding to a report. Flawtrail fetches where the reports
// stand; agents prepare and check; a person hands in and answers.

/** What the screen shows. */
export interface Overview {
  /** The platforms Flawtrail has a token for. */
  platforms: string[];
  /** Where an administrator fills in the tokens. */
  settings: string;
  programmes: number;
  fetched: Fetched | null;
  items: (Item & { rest?: Item[] })[];
  rows: ShownRow[];
  counts: ReturnType<typeof counts>;
  /** Reports on a platform that no finding here belongs to. */
  unfiled: { engagement: string; name: string; count: number }[];
  /** Programmes on a platform that no engagement here is for. Only for people who can make one. */
  loose: { name: string; platform: string; reports: number }[];
}
export interface ShownRow {
  finding: string;
  title: string;
  /** "Kelpie Pay, HackerOne 2900104" */
  where: string;
  word: string;
  tone: Tone;
  line: string;
  lineTone: Tone;
  severity: Severity;
  rating: string;
  theySay: string;
  check: { text: string; tone: Tone };
  paid: string;
  /** For the filter: neither closed nor resolved, or not handed in yet. */
  open: boolean;
}

const here = (flawtrail: Flawtrail) => `/plugins/${flawtrail.plugin.id}/reports`;
/** Whose turn it is comes first, then what waits for them, then the rest. */
const ORDER = (r: { mine: boolean; open: boolean; report: boolean }) => (r.mine ? 0 : !r.report ? 2 : r.open ? 1 : 3);

async function overview(flawtrail: Flawtrail): Promise<Overview> {
  const [kept, fetched, { platforms }, loose] = await Promise.all([readKept(flawtrail), flawtrail.storage.get<Fetched>("fetched"), connect(flawtrail), flawtrail.person?.canPlan ? flawtrail.storage.get<Loose[]>("loose") : null]);
  const choice = choiceOf(flawtrail);
  const rows = kept.rows.map((r) => {
    const { mine, ...stand } = standing(r, choice);
    const { report, finding, programme } = r;
    const open = !report || !["resolved", "closed"].includes(report.stand);
    const shown: ShownRow = {
      finding: finding.id,
      title: finding.title,
      where: `${programme.name}, ${!report ? "not handed in yet" : programme.platform === "other" ? report.id || "handed in" : nameOfReport(report)}`,
      ...stand,
      severity: finding.severity,
      rating: SEVERITIES[finding.severity],
      theySay: theySay(r),
      check: checked(r, choice),
      paid: report ? sum(report.paid) : "",
      open: open || mine,
    };
    return { shown, order: ORDER({ mine, open, report: !!report }), at: report?.handedIn.at ?? "" };
  });
  return {
    platforms: platforms.map((p) => PLATFORMS[p.id]),
    settings: `/settings/plugins/${flawtrail.plugin.id}`,
    programmes: kept.programmes.length,
    fetched,
    items: fold(turn(kept, choice)),
    rows: rows.sort((a, b) => a.order - b.order || b.at.localeCompare(a.at)).map((r) => r.shown),
    counts: counts(kept, choice.now),
    unfiled: kept.unfiled.map(({ engagement, name, count }) => ({ engagement, name, count })),
    loose: (loose ?? []).map(({ programme, reports }) => ({ name: programme.name, platform: PLATFORMS[programme.platform as PlatformId], reports })),
  };
}

const waiting = async (flawtrail: Flawtrail) => fold(turn(await readKept(flawtrail), choiceOf(flawtrail)));
/** Opens the window of a tool for the finding or engagement that is on the screen. */
const opens = (tool: string) => ({ findingId, engagementId }: { findingId: string | null; engagementId: string | null }) => {
  const input: Record<string, string> = findingId ? { finding: findingId } : { engagement: engagementId! };
  return { review: { tool, input } };
};

const NO_TOKEN = "There is no token for HackerOne or Bugcrowd yet. An administrator adds one in Settings → Plugins → Bug bounty.";
async function fetchNow(flawtrail: Flawtrail): Promise<{ started: boolean }> {
  const { platforms, problems } = await connect(flawtrail);
  if (!platforms.length) throw new Error(problems[0] ?? NO_TOKEN);
  return flawtrail.schedules.start("fetch");
}

/** On the home page. */
const SHOWN = 5;

export default definePlugin({
  schedules: {
    async fetch(_input, flawtrail) {
      const { problems, platforms } = await collect(flawtrail);
      // The other platform was still read. Failing makes Flawtrail try once more, and shows it to administrators.
      if (platforms && problems.length) throw new Error(problems.join(" "));
    },
  },

  events: {
    // One that is called like a programme is tied to it by the next fetch, so that comes at once.
    async created_engagement({ engagementId }, flawtrail) {
      if ((await flawtrail.engagements.get(engagementId!)).type === "bug_bounty" && (await connect(flawtrail)).platforms.length) await flawtrail.schedules.start("fetch");
    },
  },

  actions: {
    async fetch(_place, flawtrail) {
      const { started } = await fetchNow(flawtrail);
      return { message: started ? "Fetching. What is new shows up in a moment." : "It was fetched a moment ago. It is done once more within a minute.", href: here(flawtrail) };
    },
    connect: opens("connect_programme"),
    bring: opens("bring_in"),
    handIn: opens("hand_in"),
    answer: opens("reply"),
    check: opens("record_check"),
    record: opens("record_report"),
    update: opens("record_report"),
  },

  panels,

  widgets: {
    async turn(_input, flawtrail) {
      const items = await waiting(flawtrail);
      if (!items.length) return null;
      return {
        href: here(flawtrail),
        blocks: [{ type: "list" as const, items: [...items.slice(0, SHOWN).map((i) => ({ text: i.title.slice(0, 300), detail: i.text.slice(0, 300), href: i.finding ? `/findings/${i.finding}` : here(flawtrail) })), ...(items.length > SHOWN ? [{ text: `${items.length - SHOWN} more`, href: here(flawtrail) }] : [])] }],
      };
    },
  },

  calls: {
    overview: (_input, flawtrail) => overview(flawtrail),
    count: async (_input, flawtrail) => (await waiting(flawtrail)).length,
    fetchNow: (_input, flawtrail) => fetchNow(flawtrail),
    async settle({ input }, flawtrail) {
      const { id, done } = (input ?? {}) as { id?: unknown; done?: unknown };
      if (typeof id !== "string" || !(await settle(flawtrail, id, done !== false))) throw new Error("That isn't on the list any more. Load the page again.");
    },
  },

  tools,
  reviews,
});

