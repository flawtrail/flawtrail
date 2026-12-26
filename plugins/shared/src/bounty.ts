import { definePlugin, type Flawtrail, type FlawtrailError, type PluginDefinition, type PluginReport } from "@flawtrail/plugin-kit";
import { ASK } from "./api.ts";
import { line } from "./text.ts";

// What the bug bounty plugins have in common. Reports come in, each of them
// once, to the shared inbox or the triage of one engagement. The finding shows
// where its report stands, and what an administrator allowed goes back.
// A platform brings its own API and its own words.

/** A report as the platform has it now. */
export interface Report {
  /** The platform's own id. It is the report's name in Flawtrail for good. */
  id: string;
  /** Where it stands, in words. */
  state: string;
  tone: "neutral" | "info" | "success" | "warning";
  /** Still open there, so that it can be marked as resolved. */
  open: boolean;
  /** One that belongs in Flawtrail: from this programme, and as far along as the settings ask for. */
  wanted: boolean;
  reporter: string;
  /** What was paid for it, or "". */
  paid: string;
  /** When it was sent in (ISO 8601). */
  sent: string;
  issue: Omit<PluginReport, "rule" | "hint">;
}

export interface Platform {
  /** "HackerOne" */
  name: string;
  /** What it calls a report: "report" or "submission". */
  word: string;
  /** Which reports this goes through. With other settings it starts over. */
  scope: string;
  /** One page, the first sent in first: changed since then, and sent in after that. */
  list(o: { changed: string | null; sent: string | null; page: number }): Promise<{ reports: Report[]; more: boolean }>;
  get(id: string): Promise<Report | null>;
  link(id: string): { name: string; href: string };
  /** Throws, with what to do about it, when the token can't see the programme. */
  check(): Promise<void>;
  /** Only the programme's own team may be able to read it. */
  comment(id: string, text: string): Promise<void>;
  resolve(id: string): Promise<void>;
  /** What people read before they say yes to one of these: who sees it, and what comes of it. */
  notes: { comment: string; resolve: string };
}

export interface Webhook {
  /** Whether the platform signed this, and not too long ago. */
  isSigned(request: { headers: Record<string, string>; body: string }, flawtrail: Flawtrail): Promise<boolean>;
  /** The report it is about, or null for anything else. */
  idIn(message: unknown): string | null;
}

/**
 * What one run does at most, well inside Flawtrail's own limits. What is left
 * follows in the next run.
 */
const BACKGROUND = { reports: 100, pages: 20 };
const BUTTON = { reports: 20, pages: 3 };
/** Reports of one finding that are looked up. More than one is rare: it takes merged findings. */
const SHOWN = 5;
const HOUR = 3_600_000;
const WEEK_SECONDS = 7 * 86_400;
const CLOSED = ["closed", "cancelled"];

export const bounty = (connect: (flawtrail: Flawtrail) => Platform, webhook: Webhook): PluginDefinition =>
  definePlugin({
    schedules: {
      fetch: async (_input, flawtrail) => void (await collect(connect(flawtrail), BACKGROUND, flawtrail)),
    },

    hooks: {
      /**
       * The message only says which report to look at. What it says about the
       * report isn't used, so an old message that is sent again does no harm.
       */
      async changed({ headers, body }, flawtrail) {
        if (!(await flawtrail.secrets.has("hookSecret"))) return { status: 403, body: "Fill in the webhook secret in Flawtrail first." };
        if (!(await webhook.isSigned({ headers, body }, flawtrail))) return { status: 401, body: "The signature is wrong or too old." };
        let id: string | null;
        try {
          id = webhook.idIn(JSON.parse(body));
        } catch {
          return { status: 400, body: "That isn't JSON." };
        }
        const platform = connect(flawtrail);
        const report = id && (await platform.get(id));
        if (report) await bring(report, platform, await engagementOf(flawtrail), flawtrail);
        return { status: 200 };
      },
    },

    actions: {
      async fetch(_place, flawtrail) {
        const platform = connect(flawtrail);
        await platform.check();
        const { added, more, engagement } = await collect(platform, BUTTON, flawtrail);
        const rest = more ? " The rest follows within 15 minutes." : "";
        if (!added) return { message: `Connected to ${platform.name}. Nothing new${more ? " so far" : ""}.${rest}` };
        return {
          message: `${added} new ${platform.word}${added === 1 ? "" : "s"} in ${engagement ? `the triage of ${engagement.code}` : "the inbox"}.${rest}`,
          href: engagement ? `/engagements/${engagement.id}/triage` : "/inbox",
        };
      },

      resolve: ({ findingId }, flawtrail) => resolve(findingId!, connect(flawtrail), flawtrail),
    },

    // For AI agents. Both that ask first do what the plugin does without them, and need the same setting.
    tools: {
      async find_report({ finding }, flawtrail) {
        const found = await standing(await reportsOf(finding, flawtrail), connect(flawtrail));
        // Who sent it in and what was paid is the team's business.
        return { reports: found.map(({ link, report, problem }) => ({ report: link.name, link: link.href, ...(report ? { status: report.state, open: report.open, sent: report.sent.slice(0, 10) } : { problem }) })) };
      },

      async comment({ finding, text }, flawtrail) {
        const platform = connect(flawtrail);
        const ids = await reportsFor("comment", finding, platform, flawtrail);
        // By its text, so that a second try after an error doesn't write it twice.
        const told = await tell({ finding, ids, text, key: flawtrail.sha256(text) }, platform, flawtrail);
        return { message: told.length ? `Commented on ${platform.name}: ${names(told, platform)}`.slice(0, 300) : `This comment is on ${platform.name} already.` };
      },

      resolve: ({ finding }, flawtrail) => resolve(finding, connect(flawtrail), flawtrail),
    },

    reviews: {
      async comment({ finding }, flawtrail) {
        const platform = connect(flawtrail);
        const ids = await reportsFor("comment", finding, platform, flawtrail);
        return { notes: [{ text: `This goes on ${platform.word} ${names(ids, platform)}. ${platform.notes.comment}` }] };
      },

      async resolve({ finding }, flawtrail) {
        const platform = connect(flawtrail);
        const open = await openReports(finding, platform, flawtrail);
        if (!open.length) throw new Error(closedAlready(platform));
        const { status } = await flawtrail.findings.get(finding);
        return {
          notes: [
            { tone: "warning", text: `This marks ${platform.word} ${names(open, platform)} as resolved on ${platform.name}. ${platform.notes.resolve}` },
            ...(status === "resolved" ? [] : [{ tone: "warning" as const, text: "The finding itself isn't resolved in Flawtrail yet." }]),
          ],
        };
      },
    },

    events: {
      async retest_passed({ id: event, findingId }, flawtrail) {
        if (!flawtrail.settings.comment) return;
        const ids = await reportsOf(findingId!, flawtrail);
        if (!ids.length) return;
        const finding = await flawtrail.findings.get(findingId!);
        const text = `The fix was tested again, and it works. ${finding.ref ?? "The finding"} in Flawtrail: ${finding.url}`;
        // The same event can come twice.
        await tell({ finding: finding.id, ids, text, key: event }, connect(flawtrail), flawtrail);
      },
    },

    panels: {
      async report({ findingId }, flawtrail) {
        const ids = await reportsOf(findingId!, flawtrail);
        if (!ids.length) return null;
        const platform = connect(flawtrail);
        const word = platform.word[0]!.toUpperCase() + platform.word.slice(1);
        const shown = await standing(ids, platform);
        const facts = (r: Report) => [{ label: "Status", value: r.state, tone: r.tone }, { label: "Reporter", value: r.reporter || "Not known" }, { label: "Bounty", value: r.paid || "None yet" }, { label: "Sent in", value: r.sent.slice(0, 10) }];
        return {
          blocks: shown.flatMap(({ link, report, problem }) => [
            { type: "facts" as const, items: [{ label: word, value: link.name, href: link.href }, ...(report ? facts(report) : [])] },
            ...(problem ? [{ type: "note" as const, tone: "warning" as const, text: problem.slice(0, 1000) }] : []),
          ]),
          actions: flawtrail.settings.resolve && shown.some((s) => s.report?.open) ? ["resolve"] : [],
        };
      },
    },
  });

/** How far the plugin got. */
interface Progress {
  /** What changed before this was looked at. */
  changed: string | null;
  /** While it isn't through: when it started, and where it is. */
  started?: string;
  sent?: string;
  page?: number;
}
/** In whole seconds, as both platforms write it in their examples. */
const before = (time: string, ms: number) => new Date(Date.parse(time) - ms).toISOString().replace(/\.\d+/, "");

/**
 * Goes through what changed since the last time. In the order the reports were
 * sent in, because that never changes: by their last change, one that changes
 * meanwhile would move, and another could be missed.
 */
async function collect(platform: Platform, most: typeof BACKGROUND, flawtrail: Flawtrail) {
  const engagement = await engagementOf(flawtrail);
  const key = `progress:${flawtrail.sha256(platform.scope)}`;
  const kept = (await flawtrail.storage.get<Progress>(key)) ?? { changed: null };
  const { changed, started = new Date().toISOString() } = kept;
  let { sent = null, page = 1 }: { sent?: string | null; page?: number } = kept;
  let added = 0;
  for (let pages = 0; pages < most.pages; pages++) {
    const { reports, more } = await platform.list({ changed, sent, page });
    for (const report of reports) {
      if (added === most.reports) return { added, more: true, engagement };
      if (await bring(report, platform, engagement, flawtrail)) added++;
    }
    const last = reports.at(-1);
    if (!more || !last) {
      // An hour back, because clocks differ. What was here already is skipped.
      await flawtrail.storage.set(key, { changed: before(started, HOUR) } satisfies Progress);
      return { added, more: false, engagement };
    }
    // From the last one on, that one included: others may have come in the same second. A whole page of those has a next page.
    const next = before(last.sent, 1000);
    if (!sent || next > sent) [sent, page] = [next, 1];
    else page++;
    await flawtrail.storage.set(key, { changed, started, sent, page } satisfies Progress);
  }
  return { added, more: true, engagement };
}

/** Puts a report in Flawtrail, unless it ever was there. Says whether it is new. */
async function bring(report: Report, platform: Platform, engagement: { id: string } | null, flawtrail: Flawtrail): Promise<boolean> {
  const seen = `seen:${report.id}`;
  if (!report.wanted || (await flawtrail.storage.get(seen))) return false;
  const issue = { ...report.issue, rule: report.id };
  const { name, href } = platform.link(report.id);
  let added = 0;
  try {
    // Both of them take the same report once, also when a webhook and the schedule are here together.
    if (engagement) {
      const { created, findings } = await flawtrail.triage.add(engagement.id, [issue], { source: platform.name });
      added = created;
      if (findings[0]) await flawtrail.storage.set(`report:${report.id}`, report.id, { finding: findings[0] });
    } else {
      const hint = `${platform.name} ${platform.word} ${name}${report.reporter && ` by ${report.reporter}`}\n${href}`;
      ({ added } = await flawtrail.inbox.add([{ ...issue, hint: hint.slice(0, 500) }]));
    }
  } catch (e) {
    // One that Flawtrail doesn't take mustn't hold up the others.
    if ((e as FlawtrailError).code !== "invalid") throw e;
    flawtrail.log.error(`${name} was left out. ${(e as Error).message}`);
    return false;
  }
  await flawtrail.storage.set(seen, true);
  return added > 0;
}

/** The reports behind a finding: brought to its engagement by the plugin, or by people from the inbox. Several when findings were merged. */
async function reportsOf(finding: string, flawtrail: Flawtrail): Promise<string[]> {
  const [triaged, { items }] = await Promise.all([flawtrail.storage.list<string>("report:", { finding }), flawtrail.inbox.list({ finding })]);
  return [...new Set([...triaged.map((t) => t.value), ...items.map((i) => i.rule)])];
}

const names = (ids: string[], platform: Platform) => ids.map((id) => platform.link(id).name).join(", ");

/** Each report as it is there now, or why that isn't known. */
const standing = (ids: string[], platform: Platform) =>
  Promise.all(
    ids.slice(0, SHOWN).map(async (id) => {
      const link = platform.link(id);
      try {
        const report = await platform.get(id);
        return report ? { link, report } : { link, problem: `${platform.name} doesn't have it any more, or the token may not see it.` };
      } catch (e) {
        return { link, problem: (e as Error).message };
      }
    }),
  );

// ── Back to the platform ──

/** The reports that something is sent to. Throws while an administrator hasn't allowed it, and when there are none. */
async function reportsFor(what: "comment" | "resolve", finding: string, platform: Platform, flawtrail: Flawtrail): Promise<string[]> {
  if (!flawtrail.settings[what]) throw new Error("An administrator has to allow this first, in the plugin's settings.");
  const ids = await reportsOf(finding, flawtrail);
  if (!ids.length) throw new Error(`This finding has no ${platform.word} on ${platform.name}.`);
  return ids;
}

/** Comments on these reports, each of them once for the same key. Says which ones got it now. */
async function tell({ finding, ids, text, key }: { finding: string; ids: string[]; text: string; key: string }, platform: Platform, flawtrail: Flawtrail): Promise<string[]> {
  const told: string[] = [];
  for (const id of ids) {
    const mark = `told:${key}:${id}`;
    if (await flawtrail.storage.get(mark, { finding })) continue;
    await platform.comment(id, text);
    await flawtrail.storage.set(mark, true, { finding, ttl: WEEK_SECONDS });
    told.push(id);
  }
  return told;
}

/** The ones that can still be marked as resolved. */
async function openReports(finding: string, platform: Platform, flawtrail: Flawtrail): Promise<string[]> {
  const open: string[] = [];
  for (const id of await reportsFor("resolve", finding, platform, flawtrail)) if ((await platform.get(id))?.open) open.push(id);
  return open;
}
const closedAlready = (platform: Platform) => `It was closed on ${platform.name} already.`;

async function resolve(finding: string, platform: Platform, flawtrail: Flawtrail) {
  const open = await openReports(finding, platform, flawtrail);
  for (const id of open) await platform.resolve(id);
  return { message: open.length ? `Marked as resolved on ${platform.name}: ${names(open, platform)}`.slice(0, 300) : closedAlready(platform) };
}

/** The engagement in the settings, or null for the shared inbox. */
async function engagementOf(flawtrail: Flawtrail): Promise<{ id: string; code: string } | null> {
  const code = String(flawtrail.settings.engagement ?? "").trim().toUpperCase();
  if (!code) return null;
  let after: string | undefined;
  do {
    const page = await flawtrail.engagements.list({ limit: 200, after });
    const found = page.items.find((e) => e.code.toUpperCase() === code);
    if (found && CLOSED.includes(found.status)) {
      flawtrail.log.warn(`${found.code} is closed, so reports go to the shared inbox. Choose another engagement in the settings.`);
      return null;
    }
    if (found) return { id: found.id, code: found.code };
    after = page.next ?? undefined;
  } while (after);
  throw new Error(`The engagement ${line(code, 40)} in the settings doesn't exist, or can't be opened. ${ASK}`);
}

/** The most Flawtrail takes as one text. */
const LONGEST = 60_000;
const REST = "The rest didn't fit. Read it in the original.";

/**
 * A reporter's Markdown for a finding. Flawtrail shows pictures, links and HTML
 * in it as the plain text they are, so nothing in it can load or run. It has no
 * headings there either: they become bold lines, or they would run into the
 * text below them.
 */
export function readable(markdown: string): string {
  const out: string[] = [];
  let room = LONGEST - 200;
  /** The marks around the code this line is in. */
  let fence = "";
  for (const text of markdown.slice(0, 2 * LONGEST).toWellFormed().replace(/\r\n?/g, "\n").split("\n")) {
    const mark = /^\s*(`{3,10}|~{3,10})/.exec(text)?.[1] ?? "";
    const heading = !fence && !mark && /^#{1,6}\s+(.*)$/.exec(text)?.[1]?.replace(/\s#+\s*$/, "").replaceAll("*", "").trim();
    const shown = heading ? `\n**${heading}**\n` : text;
    if (shown.length >= room) {
      out.push(shown.slice(0, room).toWellFormed(), fence, "", REST);
      break;
    }
    out.push(shown);
    room -= shown.length + 1;
    if (!fence) fence = mark;
    else if (mark.startsWith(fence)) fence = "";
  }
  return out.join("\n").trim();
}
