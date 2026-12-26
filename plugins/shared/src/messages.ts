import { definePlugin, type EngagementSummary, type FindingSummary, type Flawtrail, type PluginDefinition, type PluginEvent, type RemediationStatus } from "@flawtrail/plugin-kit";
import { line } from "./text.ts";

// What the plugins that post in a channel have in common: what is worth a
// message, its words, and how little it gives away. A platform only knows how
// a message looks there.

type Severity = FindingSummary["severity"];

/** One finding. */
export interface Item {
  ref: string;
  url: string;
  severity: Severity;
  /** What else there is to say about it. Some of it people wrote. */
  facts: string[];
}
export interface Group {
  /** Its heading. People may have written it. */
  title?: string;
  /** The plugin's own words, or what somebody agreed to send: that can have several lines. */
  text?: string;
  items: Item[];
  /** How many findings are left out, in words. */
  more?: string;
}
export interface Message {
  /** Always the plugin's own words. */
  headline: string;
  /** The one thing it is about, such as PT-26-001. */
  about?: string;
  groups: Group[];
  link: { label: string; url: string };
}

export interface Channel {
  /** "Slack" */
  name: string;
  /**
   * What its webhook wants. What people wrote is short by now, but it still has
   * to be sent as text: a title must not become a link, a mention or
   * "<!channel>".
   */
  write(message: Message): object;
}

const DAY = 86_400_000;
const MINUTE = 60_000;
const SEVERITIES: Severity[] = ["critical", "high", "medium", "low", "info"];
const OPEN: RemediationStatus[] = ["open", "in_progress", "ready_for_retest"];
/** Findings per group. More would make a wall of text, and Teams refuses more than 28 kB. */
const MOST = 8;
/** What an agent may say, as in plugin.json. Slack takes 3,000 characters, and writes "&" with five. */
const MOST_WORDS = 600;
/** Long enough for every new try of an event or schedule. */
const REMEMBER_SECONDS = 3 * 86_400;

export const severityName = (s: Severity) => s[0]!.toUpperCase() + s.slice(1);

export const messages = (channel: Channel): PluginDefinition =>
  definePlugin({
    events: {
      /**
       * Delivering releases all findings of a report at once, and each has an
       * event of its own. They are said here, in one message; released_finding
       * stays quiet about them.
       */
      async delivered_report({ id, engagementId, time }, flawtrail) {
        const { delivered, released, releasedFrom } = flawtrail.settings;
        if (!delivered && !released) return;
        const engagement = await flawtrail.engagements.get(engagementId!);
        // Released around the time of this event, so not with an earlier delivery.
        const fresh = (await all(flawtrail, { engagementId: engagement.id })).filter((f) => f.releasedAt && Math.abs(Date.parse(f.releasedAt) - Date.parse(time)) < 10 * MINUTE);
        const named = released ? fresh.filter((f) => atLeast(f, releasedFrom)).sort((a, b) => rank(a) - rank(b)) : [];
        if (!delivered && !named.length) return;
        const counts = SEVERITIES.map((s) => [fresh.filter((f) => f.severity === s).length, s] as const).filter(([n]) => n);
        await post(channel, flawtrail, id, {
          headline: delivered ? "Report delivered" : "Findings released",
          about: codeOf(engagement),
          groups: [
            {
              title: nameOf(engagement, flawtrail),
              text: fresh.length ? `${findings(fresh.length)} released: ${counts.map(([n, s]) => `${n} ${s}`).join(", ")}` : "No new findings",
              ...some(named.map((f) => item(f, flawtrail))),
            },
          ],
          link: linkTo(engagement),
        });
      },

      async released_finding(event, flawtrail) {
        if (!flawtrail.settings.released) return;
        const finding = await flawtrail.findings.get(event.findingId!);
        if (!atLeast(finding, flawtrail.settings.releasedFrom)) return;
        const { deliveredAt } = await flawtrail.engagements.get(finding.engagement.id);
        if (deliveredAt && Date.parse(deliveredAt) >= Date.parse(finding.releasedAt!)) return;
        await tell(channel, event, flawtrail, "A finding is released");
      },

      requested_retest: (event, flawtrail) => when("retestAsked", channel, event, flawtrail, "A retest is asked for"),
      retest_passed: (event, flawtrail) => when("retestDone", channel, event, flawtrail, "The retest passed, the fix works"),
      retest_failed: (event, flawtrail) => when("retestDone", channel, event, flawtrail, "The retest failed, it is still open"),
      accepted_risk: (event, flawtrail) => when("risk", channel, event, flawtrail, "The risk of a finding is accepted"),
      risk_acceptance_expired: (event, flawtrail) => when("risk", channel, event, flawtrail, "A risk acceptance has ended, the finding is open again"),
    },

    schedules: {
      async deadlines(_input, flawtrail) {
        const { deadlines, risk } = flawtrail.settings;
        const days = Number(flawtrail.settings.days);
        const now = Date.now();
        const soon = now + days * DAY;
        const ahead = days === 1 ? "tomorrow" : `within ${days} days`;

        const due = deadlines ? (await all(flawtrail, { status: OPEN })).filter((f) => f.dueAt && Date.parse(f.dueAt) <= soon).sort((a, b) => a.dueAt!.localeCompare(b.dueAt!)) : [];
        const late = due.filter((f) => Date.parse(f.dueAt!) < now);
        const next = due.filter((f) => !late.includes(f));

        const accepted = risk ? await all(flawtrail, { status: ["risk_accepted"] }) : [];
        const ending = accepted.filter((f) => f.riskUntil && Date.parse(f.riskUntil) <= soon).sort((a, b) => a.riskUntil!.localeCompare(b.riskUntil!));

        const on = (f: FindingSummary, word: string, date: string) => item(f, flawtrail, [`${word} ${date.slice(0, 10)}`, ...(f.status === "ready_for_retest" ? ["waiting for a retest"] : [])]);
        const groups = [
          { title: `Overdue: ${findings(late.length)}`, ...some(late.map((f) => on(f, "due", f.dueAt!))) },
          { title: `Due ${ahead}: ${findings(next.length)}`, ...some(next.map((f) => on(f, "due", f.dueAt!))) },
          { title: `Accepted risk that ends ${ahead}: ${findings(ending.length)}`, ...some(ending.map((f) => on(f, "until", f.riskUntil!))) },
        ].filter((g) => g.items.length);
        if (!groups.length) return;
        // One a day, also when a run is tried again.
        await post(channel, flawtrail, `deadlines ${new Date(now).toISOString().slice(0, 10)}`, { headline: "Deadlines", groups, link: { label: "Open the findings in Flawtrail", url: flawtrail.url("/findings") } });
      },
    },

    actions: {
      async test(_input, flawtrail) {
        await send(channel, flawtrail, { headline: "Test message from Flawtrail", groups: [{ text: "The webhook works. Messages about findings will come here.", items: [] }], link: { label: "Open Flawtrail", url: flawtrail.url("/") } });
        return { message: `Sent to ${channel.name}. Look in the channel.` };
      },
    },

    tools: {
      async post_message({ engagement: engagementId, finding: findingId, text }, flawtrail) {
        const words = cleaned(text);
        if (findingId) {
          const finding = await flawtrail.findings.get(findingId);
          const one = item(finding, flawtrail);
          await send(channel, flawtrail, { headline: "A message about a finding", about: one.ref, groups: [{ text: words, items: [one] }], link: { label: "Open in Flawtrail", url: finding.url } });
        } else {
          const engagement = await flawtrail.engagements.get(engagementId);
          await send(channel, flawtrail, { headline: "A message about a test", about: codeOf(engagement), groups: [{ title: nameOf(engagement, flawtrail), text: words, items: [] }], link: linkTo(engagement) });
        }
        return { message: `Sent to ${channel.name}` };
      },
    },

    reviews: {
      async post_message({ engagement: engagementId }, flawtrail) {
        const engagement = await flawtrail.engagements.get(engagementId);
        const titles = flawtrail.settings.titles ? "" : " Titles of findings are kept out of it, so don't say where a hole is.";
        return {
          notes: [
            { tone: "warning", text: `Everyone in the channel can read this, and ${channel.name} keeps it.${titles}` },
            ...(engagement.deliveredAt ? [] : [{ tone: "warning" as const, text: `The report on ${codeOf(engagement)} isn't delivered yet, so say nothing about findings that aren't released.` }]),
          ],
        };
      },
    },
  });

// ── Sending ──

async function send({ name, write }: Channel, flawtrail: Flawtrail, message: Message): Promise<void> {
  const answer = await flawtrail.fetch({ secret: "webhook" }, { method: "POST", body: write(message) });
  if (answer.ok) return;
  const said = line(answer.text, 120);
  const gone = [401, 403, 404, 410].includes(answer.status) ? " The webhook may be switched off or deleted. An administrator can fill in a new one in Settings → Plugins." : "";
  throw new Error(`${name} answered with status ${answer.status}${said && ` (${said})`}.${gone}`);
}

/** Sends it once. An event can come twice, because a run that failed is tried again; `key` says it's the same one. */
async function post(channel: Channel, flawtrail: Flawtrail, key: string, message: Message): Promise<void> {
  const sent = `sent:${key}`;
  if (await flawtrail.storage.get(sent)) return;
  await send(channel, flawtrail, message);
  await flawtrail.storage.set(sent, true, { ttl: REMEMBER_SECONDS });
}

// ── Words ──

const findings = (n: number) => `${n} ${n === 1 ? "finding" : "findings"}`;
const rank = (f: Pick<FindingSummary, "severity">) => SEVERITIES.indexOf(f.severity);
const atLeast = (f: FindingSummary, least: unknown) => rank(f) <= SEVERITIES.indexOf(least as Severity);
const some = (items: Item[]) => ({ items: items.slice(0, MOST), ...(items.length > MOST && { more: `and ${items.length - MOST} more` }) });

const codeOf = (e: EngagementSummary) => line(e.code, 40);
/** Its title only when an administrator chose that. */
const nameOf = (e: EngagementSummary, flawtrail: Flawtrail) => (flawtrail.settings.titles ? `${codeOf(e)}, ${line(e.title, 100)}` : codeOf(e));
const linkTo = (e: EngagementSummary) => ({ label: "Open the engagement in Flawtrail", url: e.url });
/** Line by line, so it keeps its shape. */
const cleaned = (text: string) => text.split("\n").map((l) => line(l, MOST_WORDS)).join("\n");

/** What a channel gets to know about a finding. Its title only when an administrator chose that. */
const item = (f: FindingSummary, flawtrail: Flawtrail, more: string[] = []): Item => ({
  ref: f.ref ?? "Finding",
  url: f.url,
  severity: f.severity,
  facts: [...(f.system ? [line(f.system.name, 60)] : []), ...more, ...(flawtrail.settings.titles ? [line(f.title, 100)] : [])],
});

async function when(setting: string, channel: Channel, event: PluginEvent, flawtrail: Flawtrail, headline: string): Promise<void> {
  if (flawtrail.settings[setting]) await tell(channel, event, flawtrail, headline);
}

/** One finding, one message. */
async function tell(channel: Channel, { id, findingId, event }: PluginEvent, flawtrail: Flawtrail, headline: string): Promise<void> {
  const finding = await flawtrail.findings.get(findingId!);
  const until = event === "accepted_risk" && finding.riskUntil ? [`until ${finding.riskUntil.slice(0, 10)}`] : [];
  const one = item(finding, flawtrail, until);
  await post(channel, flawtrail, id, { headline, about: one.ref, groups: [{ items: [one] }], link: { label: "Open in Flawtrail", url: finding.url } });
}

async function all(flawtrail: Flawtrail, filter: { engagementId?: string; status?: RemediationStatus[] }): Promise<FindingSummary[]> {
  const found: FindingSummary[] = [];
  let after: string | undefined;
  do {
    const page = await flawtrail.findings.list({ ...filter, limit: 200, after });
    found.push(...page.items);
    after = page.next ?? undefined;
  } while (after);
  return found;
}
