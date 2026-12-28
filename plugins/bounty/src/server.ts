import { definePlugin, type Flawtrail } from "@flawtrail/plugin-kit";
import { acceptHandedIn, collect, connect, type Fetched, type Loose, ONCE } from "./collect.ts";
import { isOver, type Kept, readKept, settle, type Ways } from "./kept.ts";
import { panels } from "./panels.ts";
import { nameOfReport, type PlatformId, PLATFORMS } from "./platform.ts";
import { bringNext, looseKey, setUp, setWays } from "./programmes.ts";
import { choiceOf, counts, reviews, tools } from "./tools.ts";
import { checked, fold, type Item, setBy, standing, theySay, type Tone, turn } from "./turn.ts";
import { type Severity, SEVERITIES, sum } from "./words.ts";

// Everything about one's own bug bounty reports. An engagement belongs to a
// programme, and a finding to a report. Flawtrail fetches where the reports
// stand; agents prepare and check; a person submits and answers.

/** What the screen shows. */
export interface Overview {
  /** The platforms Flawtrail has a token for. */
  platforms: string[];
  /** Where an administrator fills in the tokens. */
  settings: string;
  programmes: ShownProgramme[];
  fetched: Fetched | null;
  items: (Item & { rest?: Item[] })[];
  rows: ShownRow[];
  counts: ReturnType<typeof counts>;
  /** Programmes on a platform that no engagement here is for. Only for people who can make one. */
  loose: { key: string; name: string; platform: string; reports: number }[];
}
export interface ShownProgramme extends Ways {
  engagement: string;
  name: string;
  /** "HackerOne, PT-27-001" */
  where: string;
  /** Reports on the platform that no finding here belongs to. */
  unfiled: number;
  /** Findings that wait in triage. */
  triage: number;
  /** Flawtrail fetches its reports, so something can come in by itself. */
  followed: boolean;
  /** Whoever is looking may change how it works. */
  canChange: boolean;
  closed: boolean;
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
  /** Who gave it this status, where the platform says another one and the line doesn't tell. */
  setBy: string;
  severity: Severity;
  rating: string;
  theySay: string;
  check: { text: string; tone: Tone };
  paid: string;
  /** Where the platform doesn't tell everything, whoever is looking can change where it stands. */
  canChange: boolean;
  /** For the filter: neither closed nor resolved, or not submitted yet. */
  open: boolean;
}

const here = (flawtrail: Flawtrail) => `/plugins/${flawtrail.plugin.id}/reports`;
/** Whose turn it is comes first, then what waits for them, then the rest. */
const ORDER = (r: { mine: boolean; open: boolean; report: boolean }) => (r.mine ? 0 : !r.report ? 2 : r.open ? 1 : 3);

/** The programmes with what happens by itself in each, the ones that are over last. */
async function programmesOf(flawtrail: Flawtrail, { programmes, unfiled, rows }: Kept, followed: PlatformId[]): Promise<ShownProgramme[]> {
  if (!programmes.length) return [];
  const at = new Map(programmes.map((p) => [p.engagement, p.programme]));
  const [auto, accept, noScope] = (await Promise.all(["auto", "accept", "noScope"].map((key) => flawtrail.storage.list(key)))).map((all) => new Set(all.map((s) => s.engagement)));
  const shown: ShownProgramme[] = [];
  let after: string | undefined;
  do {
    const page = await flawtrail.engagements.list({ team: true, limit: 200, after });
    for (const e of page.items) {
      const programme = at.get(e.id);
      if (!programme) continue;
      shown.push({
        engagement: e.id,
        name: programme.name,
        where: `${programme.platform === "other" ? "" : `${PLATFORMS[programme.platform]}, `}${e.code}`,
        auto: auto!.has(e.id),
        accept: accept!.has(e.id),
        scope: !noScope!.has(e.id),
        unfiled: unfiled.find((u) => u.engagement === e.id)?.count ?? 0,
        triage: rows.filter((r) => r.finding.engagement.id === e.id && r.finding.state === "triage").length,
        followed: followed.includes(programme.platform),
        canChange: e.canWrite,
        closed: isOver(e),
      });
    }
    after = page.next ?? undefined;
  } while (after && shown.length < programmes.length);
  return shown.sort((a, b) => Number(a.closed) - Number(b.closed) || a.name.localeCompare(b.name));
}

async function overview(flawtrail: Flawtrail): Promise<Overview> {
  const [kept, fetched, { platforms }, loose] = await Promise.all([readKept(flawtrail), flawtrail.storage.get<Fetched>("fetched"), connect(flawtrail), flawtrail.person?.canPlan ? flawtrail.storage.get<Loose[]>("loose") : null]);
  const choice = choiceOf(flawtrail);
  const programmes = await programmesOf(flawtrail, kept, platforms.map((p) => p.id));
  const told = platforms.filter((p) => p.tellsAll).map((p): PlatformId => p.id);
  const mayChange = new Set(programmes.filter((p) => p.canChange && !p.closed).map((p) => p.engagement));
  const rows = kept.rows.map((r) => {
    const { mine, ...stand } = standing(r, choice);
    const { report, finding, programme } = r;
    const open = !report || !["resolved", "closed"].includes(report.stand);
    const by = setBy(report);
    const shown: ShownRow = {
      finding: finding.id,
      title: finding.title,
      where: `${programme.name}, ${!report ? "not submitted yet" : programme.platform === "other" ? report.id || "submitted" : nameOfReport(report)}`,
      ...stand,
      setBy: by === stand.line ? "" : by,
      severity: finding.severity,
      rating: SEVERITIES[finding.severity],
      theySay: theySay(r),
      check: checked(r, choice),
      paid: report ? sum(report.paid) : "",
      canChange: !!report && !told.includes(programme.platform) && mayChange.has(finding.engagement.id),
      open: open || mine,
    };
    return { shown, order: ORDER({ mine, open, report: !!report }), at: report?.handedIn.at ?? "" };
  });
  return {
    platforms: platforms.map((p) => PLATFORMS[p.id]),
    settings: `/settings/plugins/${flawtrail.plugin.id}`,
    programmes,
    fetched,
    items: fold(turn(kept, choice)),
    rows: rows.sort((a, b) => a.order - b.order || b.at.localeCompare(a.at)).map((r) => r.shown),
    counts: counts(kept, choice.now),
    loose: (loose ?? []).map((l) => ({ key: looseKey(l), name: l.programme.name, platform: PLATFORMS[l.programme.platform], reports: l.reports })),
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
/** Reports that one press imports before the screen hears about it. */
const A_FEW = 6;
const engagementIn = (input: unknown): string => {
  const { engagement } = (input ?? {}) as { engagement?: unknown };
  if (typeof engagement !== "string") throw new Error("Which engagement?");
  return engagement;
};

export default definePlugin({
  schedules: {
    async fetch(_input, flawtrail) {
      const { problems, platforms, more } = await collect(flawtrail);
      // The rest comes in a minute, and not only with the next turn.
      if (more) await flawtrail.schedules.start("fetch");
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
      return { message: started ? "Fetching. What is new shows up in a moment." : "Fetched a moment ago. Flawtrail fetches again within a minute.", href: here(flawtrail) };
    },
    connect: opens("connect_programme"),
    settings: opens("connect_programme"),
    bring: opens("bring_in"),
    handIn: opens("hand_in"),
    answer: opens("reply"),
    check: opens("record_check"),
    record: opens("record_report"),
    update: opens("record_report"),
    paste: opens("record_report"),
    rules: opens("record_rules"),
  },

  panels,

  widgets: {
    async turn(_input, flawtrail) {
      const items = await waiting(flawtrail);
      if (!items.length) return null;
      return {
        href: here(flawtrail),
        blocks: [{ type: "list" as const, items: [...items.slice(0, SHOWN).map((i) => ({ text: i.title.slice(0, 300), detail: i.text.slice(0, 300), href: i.finding ? `/findings/${i.finding}` : i.opens && "page" in i.opens ? i.opens.page : here(flawtrail) })), ...(items.length > SHOWN ? [{ text: `${items.length - SHOWN} more`, href: here(flawtrail) }] : [])] }],
      };
    },
  },

  calls: {
    overview: (_input, flawtrail) => overview(flawtrail),
    count: async (_input, flawtrail) => (await waiting(flawtrail)).length,
    fetchNow: (_input, flawtrail) => fetchNow(flawtrail),
    setUp: ({ input }, flawtrail) => setUp(flawtrail, String((input as { key?: unknown })?.key ?? "")),
    // A few at a time, so the screen can say how far it is.
    bring: ({ input }, flawtrail) => bringNext(flawtrail, engagementIn(input), { ...ONCE, details: A_FEW }),
    async setWays({ input }, flawtrail) {
      const engagement = engagementIn(input);
      const { auto, accept, scope } = input as { auto?: unknown; accept?: unknown; scope?: unknown };
      const given = (way: unknown) => (typeof way === "boolean" ? way : undefined);
      if (!(await flawtrail.engagements.get(engagement)).canWrite) throw new Error("Only the engagement's testers can change this.");
      await setWays(flawtrail, engagement, { auto: given(auto), accept: given(accept), scope: given(scope) });
      // Whoever turns triage off doesn't want to go through what waits there either.
      return { accepted: accept === true ? await acceptHandedIn(flawtrail, engagement) : 0 };
    },
    async settle({ input }, flawtrail) {
      const { id, done } = (input ?? {}) as { id?: unknown; done?: unknown };
      if (typeof id !== "string" || !(await settle(flawtrail, id, done !== false))) throw new Error("That isn't on the list any more. Load the page again.");
    },
  },

  tools,
  reviews,
});

