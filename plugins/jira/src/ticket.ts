import type { FindingDetail, Flawtrail } from "@flawtrail/plugin-kit";
import { JiraError, line, type Issue, type Jira } from "./jira.ts";
import { bullets, fromMarkdown, heading, link, paragraph, text, type Node } from "./markdown.ts";

// One finding, one ticket. Jira can't be asked to make something only once, so
// this looks in three places first: the finding, what the plugin remembers, and
// the label that every ticket gets.

/** What is remembered about a finding's ticket. */
export interface Kept {
  /** The finding's Ticket field when this was written. Changed since: it's about another ticket. */
  ticket: string;
  id: string;
  /** The plugin made it. A ticket someone typed is followed too, but never put back. */
  ours: boolean;
  /** The stage that was acted on last. See follow() in server.ts. */
  stage: string;
}

/**
 * How long a try counts as unfinished. Jira's search can be minutes behind, so
 * a ticket made just before the connection broke may not show yet.
 */
const UNFINISHED_SECONDS = 10 * 60;
const labelOf = (finding: { id: string }) => `flawtrail-${finding.id}`;

/** Makes the ticket, or finds the one that is there, and saves it on the finding. */
export async function ticketFor(finding: FindingDetail, jira: Jira, flawtrail: Flawtrail): Promise<{ key: string; made: boolean }> {
  const at = { finding: finding.id };
  const save = async (issue: { id: string; key: string }, made: boolean) => {
    await flawtrail.storage.set("ticket", { ticket: issue.key, id: issue.id, ours: true, stage: "new" } satisfies Kept, at);
    try {
      await flawtrail.findings.update(finding.id, { ticket: issue.key });
    } catch (e) {
      throw new Error(`${issue.key} is in Jira, but Flawtrail couldn't save it on the finding: ${(e as Error).message} Try again to link it.`);
    }
    await flawtrail.storage.delete("problem", at);
    return { key: issue.key, made };
  };

  // Changes nothing, but fails when this person may not set a ticket. Better
  // now than after Jira made one.
  await flawtrail.findings.update(finding.id, {});

  const kept = await flawtrail.storage.get<Kept>("ticket", at);
  const known = (kept?.ours && (await jira.issue(kept.id))) || (await jira.labelled(labelOf(finding)));
  if (known) return save(known, false);

  // Two runs can get here together. Only one of them goes on.
  const first = await flawtrail.storage.add("making", true, { ...at, ttl: UNFINISHED_SECONDS });
  if (!first) throw new Error("A ticket for this finding was asked for a moment ago, and Jira may not show it yet. Look again in 10 minutes.");

  let issue: Awaited<ReturnType<Jira["create"]>>;
  try {
    issue = await create(finding, jira, flawtrail);
  } catch (e) {
    // After a clear no there is nothing to wait for.
    if (e instanceof JiraError && e.refused) await flawtrail.storage.delete("making", at);
    throw e;
  }
  return save(issue, true);
}

async function create(finding: FindingDetail, jira: Jira, flawtrail: Flawtrail) {
  const full = flawtrail.settings.content === "full";
  const labels = [...new Set([...String(flawtrail.settings.labels ?? "").split(/[\s,]+/).filter(Boolean), labelOf(finding)])];
  const title = `[${SEVERITY[finding.severity]}] ${finding.ref ?? ""}: ${finding.title}`;
  const send = (content: Node[]) => jira.create({ title, labels, content });
  try {
    return await send([...facts(finding), ...(full ? writeUp(finding) : [paragraph(text("The full write-up is in Flawtrail."))])]);
  } catch (e) {
    // Maybe it is the write-up Jira doesn't take. A ticket without it is better than none.
    if (!full || !(e instanceof JiraError) || e.status !== 400) throw e;
    return send([...facts(finding), paragraph(text("The write-up couldn't be put in this ticket. It is in Flawtrail."))]);
  }
}

const SEVERITY = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Info" };
const MOST_TARGETS = 20;

function facts(f: FindingDetail): Node[] {
  const row = (label: string, value: string | false | null | undefined) => (value ? [[paragraph(text(`${label}: `, { type: "strong" }), text(value))]] : []);
  const more = f.affected.length - MOST_TARGETS;
  return [
    paragraph(text(`Open ${f.ref ?? "the finding"} in Flawtrail`, link(f.url))),
    bullets([
      ...row("Severity", SEVERITY[f.severity]),
      ...row("CVSS", f.cvss && `${f.cvss.score} (${f.cvss.vector})`),
      ...row("System", f.system && line(f.system.name, 200)),
      ...row("Fix before", f.dueAt?.slice(0, 10)),
    ]),
    ...(f.affected.length ? [heading(3, text("Affected")), bullets([...f.affected.slice(0, MOST_TARGETS).map((a) => [paragraph(text(line(a, 500) || "-"))]), ...(more > 0 ? [[paragraph(text(`And ${more} more in Flawtrail.`))]] : [])])] : []),
  ];
}

function writeUp(f: FindingDetail): Node[] {
  const part = (title: string, content: Node[]) => (content.length ? [heading(2, text(title)), ...content] : []);
  const references = f.references.filter((r) => /^https?:\/\//i.test(r));
  return [
    ...part("Description", fromMarkdown(f.description)),
    ...part("Impact", fromMarkdown(f.impact)),
    ...part("Steps to reproduce", fromMarkdown(f.steps)),
    ...part("Recommendation", fromMarkdown(f.recommendation)),
    ...part("References", references.length ? [bullets(references.map((r) => [paragraph(text(r, link(r)))]))] : []),
  ];
}

const linkTo = (f: FindingDetail) => text(`${f.ref ?? "The finding"} in Flawtrail`, link(f.url));
/** A comment about what happened in Flawtrail. */
export const newsOf = (message: string, f: FindingDetail): Node[] => [paragraph(text(`${message} `), linkTo(f))];
/** A comment in somebody's own words. */
export const wordsOf = (markdown: string, f: FindingDetail): Node[] => [...fromMarkdown(markdown), paragraph(linkTo(f))];

/** The Jira issue behind a finding, as an id when it is known: that stays the same when someone moves the issue. */
export const issueOf = (finding: { ticket: string }, kept: Kept | null | undefined, jira: Jira): string | null => (kept?.ticket === finding.ticket ? kept.id : jira.keyIn(finding.ticket));

/** Where the ticket is now, in words for people. */
export const statusOf = (issue: Issue) => (issue.resolution && issue.resolution !== issue.status ? `${issue.status} (${issue.resolution})` : issue.status);
