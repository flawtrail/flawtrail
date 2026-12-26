import { definePlugin, type FindingDetail, type FindingSummary, type Flawtrail, type PluginEvent } from "@flawtrail/plugin-kit";
import { ASK } from "../../shared/src/api.ts";
import { GitHubError, type Repository } from "../../shared/src/github.ts";
import { line } from "../../shared/src/text.ts";
import { ticketWidget } from "../../shared/src/tickets.ts";
import { issuesOf, refusal, type Issue, type Issues, type Place } from "./issues.ts";
import { issueAt, issueFor, placeOf, repositoryFor, where, type Kept } from "./ticket.ts";
import { linkTo, quiet } from "./words.ts";

const MINUTE = 60_000;
const DAY = 86_400;
/** Clocks differ, and a look can end halfway. Seeing something twice does no harm. */
const OVERLAP = 60 * MINUTE;
/** Issues looked at one by one in one run: the ones somebody just typed. */
const MOST_SINGLE = 50;
/** Requests in one run, under Flawtrail's own limit. */
const MOST_REPOSITORIES = 100;

export default definePlugin({
  actions: {
    createIssue: ({ findingId }, flawtrail) => createIssue(findingId!, flawtrail),

    /** Everything that would go wrong later, for each repository in the settings. */
    async test(_input, flawtrail) {
      const github = issuesOf(flawtrail);
      const names = [...new Set(github.rules.map((r) => r.repository).filter((r) => !r.endsWith("/*")))];
      if (!names.length) throw new Error(`Fill in a repository first. ${ASK}`);
      const wrong: string[] = [];
      for (const name of names.slice(0, 40)) {
        try {
          const r = await github.repository(name);
          if (r.name.toLowerCase() !== name.toLowerCase()) wrong.push(`${name} is called ${r.name} now. Change it in the settings.`);
          if (r.open && !flawtrail.settings.public) wrong.push(refusal(r));
          else if (r.archived) wrong.push(`${r.name} is archived.`);
          else if (!r.issues) wrong.push(`Issues are switched off in ${r.name}.`);
          else await github.mayWrite(r.name);
        } catch (e) {
          if (!(e instanceof GitHubError)) throw e;
          wrong.push(`${name}: ${e.message}`);
          // The token as a whole, or too many requests: the others say the same.
          if (e.status === 401 || e.status === 429) break;
        }
      }
      for (const w of wrong) flawtrail.log.warn(w);
      if (wrong.length) throw new Error(`${wrong[0]}${wrong.length > 1 ? ` And ${wrong.length - 1} more, under Latest runs on the plugin's page.` : ""}`);
      return { message: `The token can make issues in ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}.` };
    },
  },

  tools: {
    async find_issue({ finding: id }, flawtrail) {
      const { finding, issue, why } = await issueOf(id, flawtrail);
      if (!issue) return { issue: finding.ticket || null, why };
      return { issue: where(issue), url: issue.url, state: stateOf(issue), assignees: issue.assignees };
    },

    create_issue: ({ finding }, flawtrail) => createIssue(finding, flawtrail),

    async comment({ finding: id, text }, flawtrail) {
      const { finding, github, issue } = await toCommentOn(id, flawtrail);
      await github.comment(issue, `${quiet(text)}\n\n${linkTo(finding)}`);
      return { message: `Written on ${where(issue)}`, href: issue.url };
    },
  },

  reviews: {
    async create_issue({ finding: id }, flawtrail) {
      const finding = await flawtrail.findings.get(id);
      if (finding.ticket) throw new Error(already(finding.ticket));
      const repository = await repositoryFor(finding, issuesOf(flawtrail), flawtrail);
      if (repository.open) return { notes: [{ tone: "warning", text: `${repository.name} is public, so everybody can read the issue. It gets only the finding's number and a link, never its title or text.` }] };
      const full = flawtrail.settings.content === "full";
      const gets = full ? "the full write-up, which says how to exploit the hole" : "the finding's title, severity, CVSS, targets and a link";
      return { notes: [{ tone: full ? "warning" : "info", text: `The issue goes to ${repository.name} and gets ${gets}. ${readers(repository)}` }] };
    },

    async comment({ finding }, flawtrail) {
      const { issue, repository } = await toCommentOn(finding, flawtrail);
      return { notes: [{ tone: "warning", text: readers(repository) }, ...(issue.open ? [] : [{ tone: "info" as const, text: `${where(issue)} is closed. A comment doesn't open it again.` }])] };
    },
  },

  events: {
    async released_finding({ findingId }, flawtrail) {
      if (!flawtrail.settings.onRelease) return;
      const finding = await flawtrail.findings.get(findingId!);
      const github = issuesOf(flawtrail);
      // With only some systems in the settings, the others stay without on purpose.
      if (finding.ticket || !github.target(finding.system?.key)) return;
      try {
        const { left } = await issueFor(finding, github, flawtrail);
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
      return from === to ? undefined : tell(event, flawtrail, () => `The status in Flawtrail changed from ${WORDS[from!] ?? from} to ${WORDS[to!] ?? to}.`);
    },
    requested_retest: (event, flawtrail) => tell(event, flawtrail, () => "Someone asked for a retest of the fix."),
    retest_passed: (event, flawtrail) => tell(event, flawtrail, () => "The retest shows that the fix works. The finding is resolved."),
    retest_failed: (event, flawtrail) => tell(event, flawtrail, () => "The retest shows that the finding is still open. The fix needs more work.", true),
    accepted_risk: (event, flawtrail) => tell(event, flawtrail, (f) => `The risk is accepted${f.riskUntil ? ` until ${f.riskUntil.slice(0, 10)}` : ""}.`),
    risk_acceptance_expired: (event, flawtrail) => tell(event, flawtrail, () => "The time the risk was accepted for is over. The finding is open again.", true),
    marked_false_positive: (event, flawtrail) => tell(event, flawtrail, () => "The testers marked the finding as a false positive. Nothing has to be fixed."),
  },

  schedules: {
    /**
     * Brings GitHub's news to Flawtrail. It acts when an issue was closed or
     * reopened since the last look, never on where it stands: an issue that
     * stays closed after a failed retest doesn't ask for the next one.
     */
    async follow(_input, flawtrail) {
      const github = issuesOf(flawtrail);
      const kept = new Map((await flawtrail.storage.list<Kept>("issue")).map((s) => [s.finding, s.value]));
      const places = new Map<string, { finding: FindingSummary; place: Place }[]>();
      let after: string | undefined;
      do {
        const page = await flawtrail.findings.list({ ticket: true, status: ["open", "in_progress"], limit: 200, after });
        for (const finding of page.items) {
          const place = placeOf(finding, kept.get(finding.id), github);
          if (!place?.followed) continue;
          const name = place.repository.toLowerCase();
          places.set(name, [...(places.get(name) ?? []), { finding, place }]);
        }
        after = page.next ?? undefined;
      } while (after);

      // The one that waited longest first, so with very many of them each gets its turn.
      const cursors = new Map((await flawtrail.storage.list<number>("since:")).map((s) => [s.key.slice(6), s.value]));
      const turns = [...places].sort(([a], [b]) => (cursors.get(a) ?? 0) - (cursors.get(b) ?? 0)).slice(0, MOST_REPOSITORIES);
      const wrong: string[] = [];
      let single = 0;
      for (const [name, items] of turns) {
        const started = Date.now();
        try {
          const { issues, until } = await github.changed(name, cursors.get(name) ?? started - OVERLAP);
          for (const { finding, place } of items) {
            const last = kept.get(finding.id);
            const known = last?.ticket === finding.ticket ? last : null;
            const issue = issues.get(place.number) ?? (known || single++ >= MOST_SINGLE ? null : await github.issue(place));
            if (issue) await moved(finding, issue, known, flawtrail);
          }
          await flawtrail.storage.set(`since:${name}`, until ?? started - OVERLAP);
        } catch (e) {
          if (!(e instanceof GitHubError)) throw e;
          wrong.push(`${name}: ${e.message}`);
          if (e.status === 401 || e.status === 429) break;
        }
      }
      if (wrong.length) throw new Error(wrong.join("\n"));
    },
  },

  hooks: {
    /** GitHub says which issue changed. What became of it is read from GitHub itself. */
    async changed({ headers, body }, flawtrail) {
      if (!(await flawtrail.secrets.has("hookSecret"))) return { status: 403, body: "Fill in the webhook secret in Flawtrail first." };
      if (!(await flawtrail.secrets.verify("hookSecret", body, headers["x-hub-signature-256"] ?? ""))) return { status: 401, body: "The signature is wrong. Is the secret the same as in Flawtrail?" };
      if (headers["x-github-event"] === "ping") return { body: "Flawtrail is listening." };
      if (headers["x-github-event"] !== "issues") return { body: "Flawtrail only needs the event “Issues”." };
      let id: unknown;
      try {
        id = (JSON.parse(body) as { issue?: { id?: unknown } } | null)?.issue?.id;
      } catch {
        return { status: 400, body: "Choose application/json as the content type of the webhook." };
      }
      const about = (await flawtrail.storage.list<Kept>("issue")).filter((s) => s.finding && s.value.id === id);
      if (!about.length) return { body: "No finding has this issue." };
      const github = issuesOf(flawtrail);
      for (const { finding: findingId, value: known } of about) {
        const finding = await flawtrail.findings.get(findingId!);
        if (finding.ticket !== known.ticket || !["open", "in_progress"].includes(finding.status ?? "")) continue;
        const place = placeOf(finding, known, github);
        const issue = place?.followed && (await issueAt(place, known, finding.ticket, github));
        if (issue) await moved(finding, issue, known, flawtrail);
      }
      return { body: "Thank you." };
    },
  },

  widgets: {
    async issues(_input, flawtrail) {
      const github = issuesOf(flawtrail);
      const kept = new Map((await flawtrail.storage.list<Kept>("issue")).map((s) => [s.finding, s.value]));
      return ticketWidget(flawtrail, {
        site: "GitHub",
        word: "issue",
        ours: (f) => !!placeOf(f, kept.get(f.id), github),
        done: (f) => {
          const known = kept.get(f.id);
          return known?.ticket === f.ticket && known.open === false;
        },
        // With only some systems in the settings, the others stay without on purpose.
        wanted: (f) => !!github.target(f.system?.key),
      });
    },
  },

  panels: {
    async issue({ findingId }, flawtrail) {
      const finding = await flawtrail.findings.get(findingId!);
      const at = { finding: finding.id };
      const github = issuesOf(flawtrail);
      if (!finding.ticket) {
        const target = github.target(finding.system?.key);
        if (!finding.canRemediate || !target || !["open", "in_progress"].includes(finding.status ?? "")) return null;
        const problem = await flawtrail.storage.get<string>("problem", at);
        return {
          blocks: [problem ? { type: "note", tone: "warning", text: `There is no issue yet. ${problem}`.slice(0, 1000) } : { type: "text", text: `No issue yet. It would go to ${target}.` }],
          actions: ["createIssue"],
        };
      }
      const kept = await flawtrail.storage.get<Kept>("issue", at);
      const place = placeOf(finding, kept, github);
      if (!place) return null;
      const link = (to: Place, href: string) => ({ label: "Issue", value: where(to), href });
      const known = link(place, `${github.site}/${place.repository}/issues/${place.number}`);
      if (!place.followed) return { blocks: [{ type: "facts", items: [known] }, { type: "note", tone: "neutral", text: `${place.repository} isn't one of the repositories in the settings${finding.system ? " for this system" : ""}, so Flawtrail doesn't follow the issue. ${ASK}` }] };
      try {
        const issue = await issueAt(place, kept, finding.ticket, github);
        if (!issue) return { blocks: [{ type: "note", tone: "warning", text: `GitHub doesn't have ${where(place)} any more, or the token may not see it. Change the address in the Ticket field, or empty it to make a new issue.` }] };
        // Somebody can open up a repository later on.
        const shown = kept?.ours && kept.details && kept.ticket === finding.ticket && (await github.repository(issue.repository)).open;
        const given = !issue.open && !fixed(issue) && ["open", "in_progress"].includes(finding.status ?? "");
        return {
          blocks: [
            {
              type: "facts",
              items: [link(issue, issue.url), { label: "State", value: stateOf(issue), tone: issue.open ? "info" : fixed(issue) ? "success" : "neutral" }, { label: "Assignee", value: issue.assignees.join(", ").slice(0, 500) || "Nobody yet" }],
            },
            ...(shown ? [{ type: "note" as const, tone: "danger" as const, text: `${issue.repository} is public now, and this issue has the finding's title and severity in it. Make the repository private again, or delete the issue.` }] : []),
            ...(given ? [{ type: "note" as const, tone: "neutral" as const, text: "The issue was closed without a fix, but the finding is still open. If it won't be fixed, somebody has to accept the risk here." }] : []),
          ],
        };
      } catch (e) {
        return { blocks: [{ type: "facts", items: [known] }, { type: "note", tone: "danger", text: (e as Error).message.slice(0, 1000) }] };
      }
    },
  },
});

const WORDS: Record<string, string> = { open: "open", in_progress: "in progress", ready_for_retest: "ready for retest", resolved: "resolved", risk_accepted: "risk accepted", false_positive: "false positive" };

/** Closed because the work is done. GitHub Enterprise Server doesn't always say why. */
const fixed = (issue: Issue) => !["not_planned", "duplicate"].includes(issue.reason);
const stateOf = (issue: Issue) => (issue.open ? "Open" : issue.reason === "not_planned" ? "Closed as not planned" : issue.reason === "duplicate" ? "Closed as a duplicate" : "Closed");

const already = (ticket: string) => `This finding already has the ticket ${ticket}.`.slice(0, 300);
const readers = (r: Repository) => `${r.visibility === "internal" ? "Everybody in your GitHub enterprise" : `Everyone who can read ${r.name}`} can read it, and GitHub sends it by e-mail to whoever watches the repository.`;

/** For whoever presses the button, or says yes to an agent that asked for it. */
async function createIssue(findingId: string, flawtrail: Flawtrail) {
  const finding = await flawtrail.findings.get(findingId);
  if (finding.ticket) return { message: already(finding.ticket), ...(/^https?:/.test(finding.ticket) && { href: finding.ticket }) };
  const { issue, made, left } = await issueFor(finding, issuesOf(flawtrail), flawtrail);
  return { message: (made ? `Created ${where(issue)}. ${left}` : `${where(issue)} was already on GitHub. It is linked now.`).trim().slice(0, 300), href: issue.url };
}

/** The finding's issue as it is on GitHub now, or why there is none to look at. */
async function issueOf(findingId: string, flawtrail: Flawtrail): Promise<{ finding: FindingDetail; github: Issues; issue: Issue | null; why: string }> {
  const finding = await flawtrail.findings.get(findingId);
  const github = issuesOf(flawtrail);
  const none = (why: string) => ({ finding, github, issue: null, why });
  if (!finding.ticket) return none("This finding has no issue yet.");
  const kept = await flawtrail.storage.get<Kept>("issue", { finding: finding.id });
  const place = placeOf(finding, kept, github);
  if (!place?.followed) return none(`The ticket ${line(finding.ticket, 200)} isn't an issue in the repositories from the settings, so Flawtrail doesn't follow it.`);
  const issue = await issueAt(place, kept, finding.ticket, github);
  return issue ? { finding, github, issue, why: "" } : none(`GitHub doesn't have ${where(place)} any more, or the token may not see it.`);
}

/** The issue somebody wants to write on. Never one that everybody can read: people's words can give away what was found. */
async function toCommentOn(findingId: string, flawtrail: Flawtrail) {
  const { finding, github, issue, why } = await issueOf(findingId, flawtrail);
  if (!issue) throw new Error(why);
  const repository = await github.repository(issue.repository);
  if (repository.open) throw new Error(`${repository.name} is a public repository, so everybody could read the comment. Flawtrail sends no text there.`);
  return { finding, github, issue, repository };
}

/** Acts on an issue that was closed or reopened since the last look, and remembers it. */
async function moved(finding: FindingSummary, issue: Issue, known: Kept | null, flawtrail: Flawtrail): Promise<void> {
  if ((known && known.id !== issue.id) || issue.open === known?.open) return;
  // An issue that was closed before Flawtrail knew it says nothing new.
  if (!issue.open && known && flawtrail.settings.retest && fixed(issue)) {
    try {
      await flawtrail.findings.requestRetest(finding.id, `${where(issue)} was closed on GitHub.`);
    } catch (e) {
      flawtrail.log.warn(`${finding.ref}: ${(e as Error).message}`);
      // Someone was faster: done. Anything else is tried again next time.
      if ((e as { code?: string }).code !== "conflict") return;
    }
  }
  const { id, number, repository, open } = issue;
  await flawtrail.storage.set("issue", { ticket: finding.ticket, id, number, repository, ours: !!known?.ours, details: !!known?.details, open } satisfies Kept, { finding: finding.id });
}

/** A comment on the finding's issue, once per event. With `reopen`, a closed one is opened first: the work isn't done. */
async function tell({ id, findingId }: PluginEvent, flawtrail: Flawtrail, say: (finding: FindingDetail) => string, reopen = false): Promise<void> {
  const finding = await flawtrail.findings.get(findingId!);
  if (!finding.ticket) return;
  const at = { finding: finding.id };
  const github: Issues = issuesOf(flawtrail);
  const kept = await flawtrail.storage.get<Kept>("issue", at);
  const place = placeOf(finding, kept, github);
  if (!place?.followed || (await flawtrail.storage.get(`told:${id}`, at))) return;
  const issue = await issueAt(place, kept, finding.ticket, github);
  if (!issue) return flawtrail.log.warn(`GitHub doesn't have ${where(place)} any more, or the token may not see it.`);
  const { open } = await github.repository(issue.repository);
  if (open && !flawtrail.settings.public) return flawtrail.log.warn(`${issue.repository} is public, so nothing was written there.`);
  if (reopen && !issue.open) {
    await github.reopen(issue);
    if (kept?.ticket === finding.ticket) await flawtrail.storage.set("issue", { ...kept, open: true } satisfies Kept, at);
  }
  await github.comment(issue, open ? `There is news in Flawtrail: ${linkTo(finding)}` : `${say(finding)} ${linkTo(finding)}`);
  await flawtrail.storage.set(`told:${id}`, true, { ...at, ttl: 7 * DAY });
}
