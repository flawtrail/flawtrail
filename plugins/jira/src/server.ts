import { definePlugin, type FindingDetail, type FindingSummary, type PluginEvent, type Flawtrail } from "@flawtrail/plugin-kit";
import { ticketWidget } from "../../shared/src/tickets.ts";
import { connect, line, type Issue, type Jira } from "./jira.ts";
import { issueOf, newsOf, statusOf, ticketFor, wordsOf, type Kept } from "./ticket.ts";

const DAY = 86_400;

export default definePlugin({
  actions: {
    createTicket: ({ findingId }, flawtrail) => createTicket(findingId!, flawtrail),
  },

  tools: {
    async find_ticket({ finding: id }, flawtrail) {
      const { finding, jira, issue, why } = await ticketOf(id, flawtrail);
      if (!issue) return { ticket: finding.ticket || null, why };
      return { ticket: issue.key, url: jira.browse(issue.key), status: statusOf(issue), stage: STAGES[issue.stage] ?? issue.stage, assignee: issue.assignee || null };
    },

    create_ticket: ({ finding }, flawtrail) => createTicket(finding, flawtrail),

    async comment({ finding: id, text }, flawtrail) {
      const { finding, jira, issue, why } = await ticketOf(id, flawtrail);
      if (!issue) throw new Error(why);
      await jira.comment(issue.id, wordsOf(text, finding));
      return { message: `Written on ${issue.key}`, href: jira.browse(issue.key) };
    },
  },

  reviews: {
    async create_ticket({ finding }, flawtrail) {
      const { ticket } = await flawtrail.findings.get(finding);
      if (ticket) throw new Error(already(ticket));
      const { project } = connect(flawtrail);
      const full = flawtrail.settings.content === "full";
      const gets = full ? "the full write-up, which says how to exploit the hole" : "the finding's title, severity, CVSS, targets and a link";
      return { notes: [{ tone: full ? "warning" : "info", text: `The ticket gets ${gets}. Everyone who can read the project ${project} in Jira can read it, and Jira may send it by e-mail.` }] };
    },

    async comment({ finding }, flawtrail) {
      const { issue, why } = await ticketOf(finding, flawtrail);
      if (!issue) throw new Error(why);
      return {
        notes: [
          { tone: "warning", text: `Everyone who can read ${issue.key} in Jira can read this, and Jira may send it by e-mail.` },
          ...(issue.stage === "done" ? [{ tone: "info" as const, text: `${issue.key} is ${statusOf(issue)} in Jira. A comment doesn't open it again.` }] : []),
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
        await ticketFor(finding, connect(flawtrail), flawtrail);
      } catch (e) {
        // Nobody is watching this run, so the panel says it.
        await flawtrail.storage.set("problem", (e as Error).message, { finding: finding.id });
        throw e;
      }
    },

    changed_remediation: (event, flawtrail) => {
      const { from, to } = event.details;
      // Also comes when only the ticket was changed.
      return from === to ? undefined : tell(event, flawtrail, () => `The status in Flawtrail changed from ${WORDS[from!] ?? from} to ${WORDS[to!] ?? to}.`);
    },
    requested_retest: (event, flawtrail) => tell(event, flawtrail, () => "Someone asked for a retest of the fix."),
    retest_passed: (event, flawtrail) => tell(event, flawtrail, () => "The retest shows that the fix works. The finding is resolved."),
    retest_failed: (event, flawtrail) => tell(event, flawtrail, () => "The retest shows that the finding is still open. The fix needs more work."),
    accepted_risk: (event, flawtrail) => tell(event, flawtrail, (f) => `The risk is accepted${f.riskUntil ? ` until ${f.riskUntil.slice(0, 10)}` : ""}.`),
    risk_acceptance_expired: (event, flawtrail) => tell(event, flawtrail, () => "The time the risk was accepted for is over. The finding is open again."),
    marked_false_positive: (event, flawtrail) => tell(event, flawtrail, () => "The testers marked the finding as a false positive. Nothing has to be fixed."),
  },

  schedules: {
    /**
     * Brings Jira's progress to Flawtrail. It acts when a ticket has moved since
     * the last look, never on where it stands. So a ticket that stays "Done"
     * after a failed retest doesn't ask for the next one, and a status that
     * someone sets in Flawtrail isn't set back.
     */
    async follow(_input, flawtrail) {
      const jira = connect(flawtrail);
      const kept = new Map((await flawtrail.storage.list<Kept>("ticket")).map((s) => [s.finding, s.value]));
      const open: { finding: FindingSummary; id: string }[] = [];
      let after: string | undefined;
      do {
        const page = await flawtrail.findings.list({ ticket: true, status: ["open", "in_progress"], limit: 200, after });
        for (const finding of page.items) {
          const id = issueOf(finding, kept.get(finding.id), jira);
          if (id) open.push({ finding, id });
        }
        after = page.next ?? undefined;
      } while (after);

      const issues = await jira.issues(open.map((o) => o.id));
      for (const { finding, id } of open) {
        const issue = issues.get(id);
        const last = kept.get(finding.id);
        const known = last?.ticket === finding.ticket ? last : null;
        if (!issue || issue.stage === known?.stage) continue;
        try {
          if (issue.stage === "indeterminate" && finding.status === "open") await flawtrail.findings.update(finding.id, { status: "in_progress" });
          // A ticket that was done before Flawtrail knew it says nothing new.
          if (issue.stage === "done" && known && flawtrail.settings.retest) await flawtrail.findings.requestRetest(finding.id, `${issue.key} is ${statusOf(issue)} in Jira.`);
        } catch (e) {
          flawtrail.log.warn(`${finding.ref}: ${(e as Error).message}`);
          // Someone was faster and it has moved on: done. Anything else is tried again next time.
          if ((e as { code?: string }).code !== "conflict") continue;
        }
        await flawtrail.storage.set("ticket", { ticket: finding.ticket, id: issue.id, ours: !!known?.ours, stage: issue.stage } satisfies Kept, { finding: finding.id });
      }
    },
  },

  widgets: {
    async tickets(_input, flawtrail) {
      const jira = connect(flawtrail);
      const kept = new Map((await flawtrail.storage.list<Kept>("ticket")).map((s) => [s.finding, s.value]));
      return ticketWidget(flawtrail, {
        site: "Jira",
        word: "ticket",
        ours: (f) => !!issueOf(f, kept.get(f.id), jira),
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
        return problem ? { blocks: [{ type: "note", tone: "warning", text: `There is no Jira ticket yet. ${problem}`.slice(0, 1000) }], actions: ["createTicket"] } : null;
      }
      const jira = connect(flawtrail);
      const id = issueOf(finding, await flawtrail.storage.get<Kept>("ticket", at), jira);
      if (!id) return null;
      const ticket = (key: string) => ({ label: "Ticket", value: key, href: jira.browse(key) });
      try {
        const issue = await jira.issue(id);
        if (!issue) return { blocks: [{ type: "note", tone: "warning", text: `Jira has no ${finding.ticket}, or its account may not see it.` }] };
        return {
          blocks: [{ type: "facts", items: [ticket(issue.key), { label: "Status", value: statusOf(issue), tone: TONES[issue.stage] ?? "neutral" }, { label: "Assignee", value: issue.assignee || "Nobody yet" }] }],
        };
      } catch (e) {
        const key = jira.keyIn(finding.ticket);
        return { blocks: [...(key ? [{ type: "facts" as const, items: [ticket(key)] }] : []), { type: "note", tone: "danger", text: (e as Error).message.slice(0, 1000) }] };
      }
    },
  },
});

/** Jira's own names for its groups of statuses, in words that say something. */
const STAGES: Record<string, string> = { new: "to do", indeterminate: "in progress", done: "done" };
const TONES: Record<string, "info" | "success"> = { indeterminate: "info", done: "success" };
const WORDS: Record<string, string> = { open: "open", in_progress: "in progress", ready_for_retest: "ready for retest", resolved: "resolved", risk_accepted: "risk accepted", false_positive: "false positive" };

const already = (ticket: string) => `This finding already has the ticket ${ticket}.`.slice(0, 300);

/** For whoever presses the button, or says yes to an agent that asked for it. */
async function createTicket(findingId: string, flawtrail: Flawtrail) {
  const finding = await flawtrail.findings.get(findingId);
  const jira = connect(flawtrail);
  if (finding.ticket) {
    const key = jira.keyIn(finding.ticket);
    return { message: already(finding.ticket), ...(key && { href: jira.browse(key) }) };
  }
  const { key, made } = await ticketFor(finding, jira, flawtrail);
  return { message: made ? `Created ${key}` : `${key} was already in Jira. It is linked now.`, href: jira.browse(key) };
}

/** The finding's ticket as it is in Jira now, or why there is none to look at. */
async function ticketOf(findingId: string, flawtrail: Flawtrail): Promise<{ finding: FindingDetail; jira: Jira; issue: Issue | null; why: string }> {
  const finding = await flawtrail.findings.get(findingId);
  const jira = connect(flawtrail);
  const none = (why: string) => ({ finding, jira, issue: null, why });
  if (!finding.ticket) return none("This finding has no ticket yet.");
  const id = issueOf(finding, await flawtrail.storage.get<Kept>("ticket", { finding: finding.id }), jira);
  if (!id) return none(`The ticket ${line(finding.ticket, 200)} isn't in the Jira project ${jira.project}, so Flawtrail doesn't follow it.`);
  const issue = await jira.issue(id);
  return issue ? { finding, jira, issue, why: "" } : none(`Jira has no ${line(finding.ticket, 200)}, or its account may not see it.`);
}

/** A comment on the finding's ticket, once per event. */
async function tell({ id, findingId }: PluginEvent, flawtrail: Flawtrail, say: (finding: FindingDetail) => string): Promise<void> {
  const finding = await flawtrail.findings.get(findingId!);
  if (!finding.ticket) return;
  const at = { finding: finding.id };
  const jira = connect(flawtrail);
  const issue = issueOf(finding, await flawtrail.storage.get<Kept>("ticket", at), jira);
  if (!issue || (await flawtrail.storage.get(`told:${id}`, at))) return;
  await jira.comment(issue, newsOf(say(finding), finding));
  await flawtrail.storage.set(`told:${id}`, true, { ...at, ttl: 7 * DAY });
}
