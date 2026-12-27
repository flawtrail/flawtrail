import { definePlugin, type FetchOptions, type FetchResponse, type FindingDetail, type FindingSummary, type Flawtrail, type PluginDefinition, type PluginEvent } from "@flawtrail/plugin-kit";
import type { Node } from "../../jira/src/markdown.ts";
import { ASK, PlatformError } from "./api.ts";
import { hasSecret } from "./secret.ts";
import { line } from "./text.ts";
import { ticketWidget } from "./tickets.ts";
import { contentOf, newsOf, titleOf, wordsOf } from "./write-up.ts";

// What the plugins for Azure DevOps and ServiceNow have in common: one ticket
// for a finding, and what happens on either side is told to the other once.
// A system brings its own API and its own words.

/** Where a ticket is, in every workflow: worked on, done, or anything else. */
export type Stage = "other" | "progress" | "done";

export interface Ticket {
  /** The system's own id. It stays the same when the ticket moves. */
  id: string;
  /** What people call it: "Bug 12", "INC0010023". */
  name: string;
  url: string;
  status: string;
  stage: Stage;
  /** "" when nobody has it. */
  assignee: string;
}

export interface NewTicket {
  title: string;
  content: Node[];
  severity: FindingDetail["severity"];
  /** Goes on the ticket, so that it can be found again. */
  mark: string;
}

export interface Tracker {
  /** "Azure DevOps" */
  name: string;
  /** Where tickets are: "the project Security". */
  place: string;
  /** The ticket somebody typed on a finding, as an id or a number to ask for. null when it isn't from here. */
  refIn(ticket: string): string | null;
  linkTo(ref: string): string;
  /** What a finding's Ticket field gets: at most 300 characters that refIn knows. */
  fieldFor(ticket: Ticket): string;
  get(ref: string): Promise<Ticket | null>;
  /** Many at once, by every name they were asked for with. What was deleted, or can't be seen, isn't there. */
  many(refs: string[]): Promise<Map<string, Ticket>>;
  /** The ticket with this mark, if there is one. */
  marked(mark: string): Promise<Ticket | null>;
  /** `left`: what the system didn't take of it, or "". */
  create(ticket: NewTicket): Promise<{ ticket: Ticket; left: string }>;
  comment(id: string, content: Node[]): Promise<void>;
  /** Throws, with what to do about it, when a ticket can't be made. Says what works. Makes nothing. */
  check(): Promise<string>;
  /** The id of the ticket an incoming call is about, or null for anything else. */
  idIn(message: unknown): string | null;
}

export class TrackerError extends PlatformError {
  /** The system said no, so nothing was made or changed. After anything else nobody knows. */
  get refused() {
    return this.status >= 400 && this.status < 500 && this.status !== 408;
  }
}

/** What is remembered about a finding's ticket. */
interface Kept {
  /** The finding's Ticket field when this was written. Changed since: it's about another ticket. */
  ticket: string;
  id: string;
  /** The plugin made it. A ticket someone typed is followed too, but never put back. */
  ours: boolean;
  /** The stage that was acted on last. See follow() below. */
  stage: Stage;
}

const DAY = 86_400;
const FOLLOWED = ["open", "in_progress"];

export const tracker = (connect: (flawtrail: Flawtrail) => Tracker): PluginDefinition =>
  definePlugin({
    actions: {
      createTicket: ({ findingId }, flawtrail) => createTicket(findingId!, connect(flawtrail), flawtrail),
      test: async (_input, flawtrail) => ({ message: (await connect(flawtrail).check()).slice(0, 300) }),
    },

    tools: {
      async find_ticket({ finding: id }, flawtrail) {
        const { finding, ticket, why } = await ticketOf(id, connect(flawtrail), flawtrail);
        if (!ticket) return { ticket: finding.ticket || null, why };
        return { ticket: ticket.name, url: ticket.url, status: ticket.status, stage: STAGES[ticket.stage], assignee: ticket.assignee || null };
      },

      create_ticket: ({ finding }, flawtrail) => createTicket(finding, connect(flawtrail), flawtrail),

      async comment({ finding: id, text }, flawtrail) {
        const there = connect(flawtrail);
        const { finding, ticket, why } = await ticketOf(id, there, flawtrail);
        if (!ticket) throw new Error(why);
        await there.comment(ticket.id, wordsOf(text, finding));
        return { message: `Written on ${ticket.name}`, href: ticket.url };
      },
    },

    reviews: {
      async create_ticket({ finding }, flawtrail) {
        const { ticket } = await flawtrail.findings.get(finding);
        if (ticket) throw new Error(already(ticket));
        const { name, place } = connect(flawtrail);
        const full = flawtrail.settings.content === "full";
        const gets = full ? "the full write-up, which says how to exploit the hole" : "the finding's title, severity, CVSS, targets and a link";
        return { notes: [{ tone: full ? "warning" : "info", text: `The ticket gets ${gets}. Everyone who can read ${place} in ${name} can read it, and ${name} may send it by e-mail.` }] };
      },

      async comment({ finding }, flawtrail) {
        const there = connect(flawtrail);
        const { ticket, why } = await ticketOf(finding, there, flawtrail);
        if (!ticket) throw new Error(why);
        return {
          notes: [
            { tone: "warning", text: `Everyone who can read ${ticket.name} in ${there.name} can read this, and ${there.name} may send it by e-mail.` },
            ...(ticket.stage === "done" ? [{ tone: "info" as const, text: `${ticket.name} is ${ticket.status} in ${there.name}. A comment doesn't open it again.` }] : []),
          ],
        };
      },
    },

    events: {
      async released_finding({ findingId }, flawtrail) {
        if (!flawtrail.settings.onRelease) return;
        const finding = await flawtrail.findings.get(findingId!);
        if (finding.ticket) return;
        try {
          const { left } = await ticketFor(finding, connect(flawtrail), flawtrail);
          if (left) flawtrail.log.warn(left);
        } catch (e) {
          // Nobody is watching this run, so the panel says it.
          await flawtrail.storage.set("problem", (e as Error).message, { finding: finding.id });
          throw e;
        }
      },

      changed_remediation: (event, flawtrail) => {
        const { from, to } = event.details;
        // Also comes when only the ticket was changed.
        return from === to ? undefined : tell(event, connect, flawtrail, () => `The status in Flawtrail changed from ${WORDS[from!] ?? from} to ${WORDS[to!] ?? to}.`);
      },
      requested_retest: (event, flawtrail) => tell(event, connect, flawtrail, () => "Someone asked for a retest of the fix."),
      retest_passed: (event, flawtrail) => tell(event, connect, flawtrail, () => "The retest shows that the fix works. The finding is resolved."),
      retest_failed: (event, flawtrail) => tell(event, connect, flawtrail, () => "The retest shows that the finding is still open. The fix needs more work."),
      accepted_risk: (event, flawtrail) => tell(event, connect, flawtrail, (f) => `The risk is accepted${f.riskUntil ? ` until ${f.riskUntil.slice(0, 10)}` : ""}.`),
      risk_acceptance_expired: (event, flawtrail) => tell(event, connect, flawtrail, () => "The time the risk was accepted for is over. The finding is open again."),
      marked_false_positive: (event, flawtrail) => tell(event, connect, flawtrail, () => "The testers marked the finding as a false positive. Nothing has to be fixed."),
    },

    schedules: {
      /**
       * Brings what happened to the tickets to Flawtrail. It acts when a ticket
       * has moved since the last look, never on where it stands. So a ticket
       * that stays closed after a failed retest doesn't ask for the next one,
       * and a status that someone sets in Flawtrail isn't set back.
       */
      async follow(_input, flawtrail) {
        const there = connect(flawtrail);
        const kept = await allKept(flawtrail);
        const open: { finding: FindingSummary; ref: string }[] = [];
        let after: string | undefined;
        do {
          const page = await flawtrail.findings.list({ ticket: true, status: ["open", "in_progress"], limit: 200, after });
          for (const finding of page.items) {
            const ref = refOf(finding, kept.get(finding.id), there);
            if (ref) open.push({ finding, ref });
          }
          after = page.next ?? undefined;
        } while (after);

        const tickets = open.length ? await there.many([...new Set(open.map((o) => o.ref))]) : new Map<string, Ticket>();
        for (const { finding, ref } of open) {
          const ticket = tickets.get(ref);
          if (ticket) await moved(finding, ticket, kept.get(finding.id), there, flawtrail);
        }
      },
    },

    hooks: {
      /**
       * The call only says which ticket to look at. What became of it is read
       * from the system itself, so an old call that is sent again does no harm.
       */
      async changed({ headers, body }, flawtrail) {
        if (!(await flawtrail.secrets.has("hookSecret"))) return { status: 403, body: "Fill in the secret for incoming calls in Flawtrail first." };
        if (!(await hasSecret(headers, "hookSecret", flawtrail))) return { status: 401, body: "The secret is wrong. Is it the same as in Flawtrail?" };
        const there = connect(flawtrail);
        let id: string | null;
        try {
          id = there.idIn(JSON.parse(body));
        } catch {
          return { status: 400, body: "That isn't JSON." };
        }
        const about = id ? [...(await allKept(flawtrail))].filter(([, k]) => k.id === id) : [];
        if (!about.length) return { body: "No finding has this ticket." };
        for (const [findingId, known] of about) {
          const finding = await flawtrail.findings.get(findingId);
          if (finding.ticket !== known.ticket || !FOLLOWED.includes(finding.status ?? "")) continue;
          const ticket = await there.get(known.id);
          if (ticket) await moved(finding, ticket, known, there, flawtrail);
        }
        return { body: "Thank you." };
      },
    },

    widgets: {
      async tickets(_input, flawtrail) {
        const there = connect(flawtrail);
        const kept = await allKept(flawtrail);
        return ticketWidget(flawtrail, {
          site: there.name,
          word: "ticket",
          ours: (f) => !!refOf(f, kept.get(f.id), there),
          done: (f) => {
            const known = kept.get(f.id);
            return known?.ticket === f.ticket && known.stage === "done";
          },
        });
      },
    },

    panels: {
      async ticket({ findingId }, flawtrail) {
        const finding = await flawtrail.findings.get(findingId!);
        const at = { finding: finding.id };
        if (!finding.ticket) {
          const problem = await flawtrail.storage.get<string>("problem", at);
          return problem ? { blocks: [{ type: "note", tone: "warning", text: `There is no ticket yet. ${problem}`.slice(0, 1000) }], actions: ["createTicket"] } : null;
        }
        const there = connect(flawtrail);
        const ref = refOf(finding, await flawtrail.storage.get<Kept>("ticket", at), there);
        if (!ref) return null;
        try {
          const ticket = await there.get(ref);
          if (!ticket) return { blocks: [{ type: "note", tone: "warning", text: gone(finding, there) }] };
          return {
            blocks: [
              {
                type: "facts",
                items: [{ label: "Ticket", value: ticket.name, href: ticket.url }, { label: "Status", value: ticket.status, tone: TONES[ticket.stage] }, { label: "Assignee", value: ticket.assignee || "Nobody yet" }],
              },
            ],
          };
        } catch (e) {
          return { blocks: [{ type: "facts", items: [{ label: "Ticket", value: finding.ticket, href: there.linkTo(ref) }] }, { type: "note", tone: "danger", text: (e as Error).message.slice(0, 1000) }] };
        }
      },
    },
  });

const STAGES: Record<Stage, string> = { other: "to do", progress: "in progress", done: "done" };
const TONES: Record<Stage, "neutral" | "info" | "success"> = { other: "neutral", progress: "info", done: "success" };
const WORDS: Record<string, string> = { open: "open", in_progress: "in progress", ready_for_retest: "ready for retest", resolved: "resolved", risk_accepted: "risk accepted", false_positive: "false positive" };

const already = (ticket: string) => `This finding already has the ticket ${ticket}.`.slice(0, 300);
const gone = (finding: { ticket: string }, there: Tracker) => `${there.name} doesn't have ${line(finding.ticket, 200)}, or its account may not see it.`;

const allKept = async (flawtrail: Flawtrail) => new Map((await flawtrail.storage.list<Kept>("ticket")).flatMap((s) => (s.finding ? [[s.finding, s.value] as const] : [])));
/** The ticket behind a finding, by its id when that is known. */
const refOf = (finding: { ticket: string }, kept: Kept | null | undefined, there: Tracker): string | null => (kept?.ticket === finding.ticket ? kept.id : there.refIn(finding.ticket));

/** The finding's ticket as it is now, or why there is none to look at. */
async function ticketOf(findingId: string, there: Tracker, flawtrail: Flawtrail): Promise<{ finding: FindingDetail; ticket: Ticket | null; why: string }> {
  const finding = await flawtrail.findings.get(findingId);
  const none = (why: string) => ({ finding, ticket: null, why });
  if (!finding.ticket) return none("This finding has no ticket yet.");
  const ref = refOf(finding, await flawtrail.storage.get<Kept>("ticket", { finding: finding.id }), there);
  if (!ref) return none(`The ticket ${line(finding.ticket, 200)} isn't in ${there.place} in ${there.name}, so Flawtrail doesn't follow it.`);
  const ticket = await there.get(ref);
  return ticket ? { finding, ticket, why: "" } : none(gone(finding, there));
}

/** Acts on a ticket that has moved since the last look, and remembers where it is. */
async function moved(finding: FindingSummary, ticket: Ticket, last: Kept | undefined, there: Tracker, flawtrail: Flawtrail): Promise<void> {
  const known = last?.ticket === finding.ticket ? last : null;
  if (ticket.stage === known?.stage) return;
  try {
    if (ticket.stage === "progress" && finding.status === "open") await flawtrail.findings.update(finding.id, { status: "in_progress" });
    // A ticket that was done before Flawtrail knew it says nothing new.
    if (ticket.stage === "done" && known && flawtrail.settings.retest) await flawtrail.findings.requestRetest(finding.id, `${ticket.name} is ${ticket.status} in ${there.name}.`);
  } catch (e) {
    flawtrail.log.warn(`${finding.ref}: ${(e as Error).message}`);
    // Someone was faster and it has moved on: done. Anything else is tried again next time.
    if ((e as { code?: string }).code !== "conflict") return;
  }
  await flawtrail.storage.set("ticket", { ticket: finding.ticket, id: ticket.id, ours: !!known?.ours, stage: ticket.stage } satisfies Kept, { finding: finding.id });
}

/** A comment on the finding's ticket, once per event. */
async function tell({ id: event, findingId }: PluginEvent, connect: (flawtrail: Flawtrail) => Tracker, flawtrail: Flawtrail, say: (finding: FindingDetail) => string): Promise<void> {
  const finding = await flawtrail.findings.get(findingId!);
  if (!finding.ticket) return;
  const at = { finding: finding.id };
  const there = connect(flawtrail);
  const kept = await flawtrail.storage.get<Kept>("ticket", at);
  const ref = refOf(finding, kept, there);
  if (!ref || (await flawtrail.storage.get(`told:${event}`, at))) return;
  const id = ref === kept?.id ? ref : (await there.get(ref))?.id;
  if (!id) return flawtrail.log.warn(gone(finding, there));
  await there.comment(id, newsOf(say(finding), finding));
  await flawtrail.storage.set(`told:${event}`, true, { ...at, ttl: 7 * DAY });
}

// ── One finding, one ticket ──
//
// None of these systems can be asked to make something only once. So this looks
// in three places first: the finding, what the plugin remembers, and the mark
// that every ticket gets.

/** How long a try counts as unfinished: a ticket made just before the connection broke may not show at once. */
const UNFINISHED_SECONDS = 10 * 60;

/** For whoever presses the button, or says yes to an agent that asked for it. */
async function createTicket(findingId: string, there: Tracker, flawtrail: Flawtrail) {
  const finding = await flawtrail.findings.get(findingId);
  if (finding.ticket) {
    const ref = there.refIn(finding.ticket);
    return { message: already(finding.ticket), ...(ref && { href: there.linkTo(ref) }) };
  }
  const { ticket, made, left } = await ticketFor(finding, there, flawtrail);
  return { message: (made ? `Created ${ticket.name}${left && `. ${left}`}` : `${ticket.name} was already in ${there.name}. It is linked now.`).slice(0, 300), href: ticket.url };
}

/** Makes the ticket, or finds the one that is there, and saves it on the finding. */
async function ticketFor(finding: FindingDetail, there: Tracker, flawtrail: Flawtrail): Promise<{ ticket: Ticket; made: boolean; left: string }> {
  const at = { finding: finding.id };
  const mark = `flawtrail-${finding.id}`;
  // One that was there already may have moved, and the next look acts on that.
  const save = async (ticket: Ticket, stage: Stage) => {
    const field = there.fieldFor(ticket);
    await flawtrail.storage.set("ticket", { ticket: field, id: ticket.id, ours: true, stage } satisfies Kept, at);
    try {
      await flawtrail.findings.update(finding.id, { ticket: field });
    } catch (e) {
      throw new Error(`${ticket.name} is in ${there.name}, but Flawtrail couldn't save it on the finding: ${(e as Error).message} Try again to link it.`);
    }
    await flawtrail.storage.delete("problem", at);
  };

  // Changes nothing, but fails when this person may not set a ticket. Better
  // now than after there is one.
  await flawtrail.findings.update(finding.id, {});

  const kept = await flawtrail.storage.get<Kept>("ticket", at);
  const known = (kept?.ours && (await there.get(kept.id))) || (await there.marked(mark));
  if (known) {
    await save(known, "other");
    return { ticket: known, made: false, left: "" };
  }

  // Two runs can get here together. Only one of them goes on.
  const first = await flawtrail.storage.add("making", true, { ...at, ttl: UNFINISHED_SECONDS });
  if (!first) throw new Error(`A ticket for this finding was asked for a moment ago, and ${there.name} may not show it yet. Look again in 10 minutes.`);

  let made: Awaited<ReturnType<Tracker["create"]>>;
  try {
    made = await there.create({ title: titleOf(finding), content: contentOf(finding, flawtrail.settings.content === "full"), severity: finding.severity, mark });
  } catch (e) {
    // After a clear no there is nothing to wait for.
    if (e instanceof TrackerError && e.refused) await flawtrail.storage.delete("making", at);
    throw e;
  }
  await save(made.ticket, made.ticket.stage);
  return { ...made, made: true };
}

// ── For the API of a system ──

/** Asking on after a no makes it take longer, so every run of the plugin waits. */
const PAUSE = "pause";
const LONGEST_PAUSE = 2 * 3600;

/** Requests that are all signed in the same way, and that stop for as long as the system asks for. */
export function caller(flawtrail: Flawtrail, name: string, auth: NonNullable<FetchOptions["auth"]>) {
  let until: number | undefined;
  return async (url: string, o: Pick<FetchOptions, "method" | "headers" | "body"> = {}): Promise<FetchResponse> => {
    until ??= (await flawtrail.storage.get<number>(PAUSE)) ?? 0;
    if (until > Date.now()) throw tooMany(name, until);
    const answer = await flawtrail.fetch(url, { ...o, headers: { accept: "application/json", ...o.headers }, auth, timeout: 12 });
    const after = Number(answer.headers["retry-after"]);
    if (answer.status !== 429 && !(answer.status === 503 && after > 0)) return answer;
    const seconds = Math.min(Math.ceil(after > 0 ? after : 60), LONGEST_PAUSE);
    until = Date.now() + seconds * 1000;
    await flawtrail.storage.set(PAUSE, until, { ttl: seconds });
    throw tooMany(name, until);
  };
}

function tooMany(name: string, until: number): TrackerError {
  const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
  return new TrackerError(`${name} is getting too many requests. Try again in ${minutes === 1 ? "a minute" : `${minutes} minutes`}.`, 429);
}

/** The answer as JSON, or null when it is something else: a sign-in page, or nothing. */
export function jsonIn(answer: FetchResponse): unknown {
  try {
    return answer.json();
  } catch {
    return null;
  }
}

// ── What administrators type ──

export const setting = (flawtrail: Flawtrail, key: string) => String(flawtrail.settings[key] ?? "").trim();
/** "In Progress, Doing" */
export const listIn = (text: string) => text.split(",").map((s) => s.trim()).filter(Boolean);
/** "name = value", one on each line. */
export const linesIn = (text: string): [name: string, value: string][] =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const at = l.indexOf("=");
      if (at < 1) throw new TrackerError(`The line “${line(l, 80)}” in the settings has no =. Write it as name = value. ${ASK}`, 400);
      return [l.slice(0, at).trim(), l.slice(at + 1).trim()];
    });
/** What a ticket gets for this severity: "high = 1, 2" gives 1 and 2. */
export const valuesFor = (severity: string, text: string): string[] => linesIn(text).find(([name]) => name.toLowerCase() === severity)?.[1].split(",").map((v) => v.trim()) ?? [];

/** What an administrator calls done or in progress, by any of a state's names. */
export const stageOf = (names: string[], { progress, done }: { progress: string[]; done: string[] }, otherwise: Stage = "other"): Stage => {
  const is = (list: string[]) => list.some((s) => names.some((n) => n.toLowerCase() === s.toLowerCase()));
  return is(done) ? "done" : is(progress) ? "progress" : otherwise;
};
