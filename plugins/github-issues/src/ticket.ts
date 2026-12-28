import type { FindingDetail, Flawtrail } from "@flawtrail/plugin-kit";
import { ASK } from "../../shared/src/api.ts";
import { GitHubError, type Repository } from "../../shared/src/github.ts";
import { line } from "../../shared/src/text.ts";
import { refusal, type Issue, type Issues, type Place } from "./issues.ts";
import { bare, full, markOf } from "./words.ts";

// One finding, one issue. GitHub can't be asked to make something only once, so
// this looks first: at the finding, at what the plugin remembers, and after a
// try that ended without an answer also at the newest issues of the repository.

/** What is remembered about a finding's issue. */
export interface Kept extends Place {
  /** The finding's Ticket field when this was written. Changed since: it's about another ticket. */
  ticket: string;
  id: number;
  /** The plugin made it. An issue someone typed is followed too, but never put back. */
  ours: boolean;
  /** The issue has the finding's title and severity in it. */
  details: boolean;
  /** What was acted on last. See follow() in server.ts. */
  open: boolean;
}

/** Longer than any run. */
const BUSY_SECONDS = 180;

export const where = (p: Place) => `${p.repository}#${p.number}`;

/** The issue behind a finding: the one that is remembered while the Ticket field still names it, else the one somebody typed. */
export function placeOf(finding: { ticket: string; system: { key: string } | null }, kept: Kept | null | undefined, github: Issues): (Place & { followed: boolean }) | null {
  if (kept?.ours && kept.ticket === finding.ticket) return { repository: kept.repository, number: kept.number, followed: true };
  return github.typed(finding.ticket, finding.system?.key);
}
/** That issue on GitHub. Another one with its number, in a repository that was made anew, isn't it. */
export async function issueAt(place: Place, kept: Kept | null | undefined, ticket: string, github: Issues): Promise<Issue | null> {
  const issue = await github.issue(place);
  return issue && kept?.ticket === ticket && kept.id !== issue.id ? null : issue;
}

/** The repository where the issue for a finding goes. Says why when none can be made there. */
export async function repositoryFor(finding: FindingDetail, github: Issues, flawtrail: Flawtrail): Promise<Repository> {
  const name = github.target(finding.system?.key);
  if (!name) throw new Error(`The settings don't say which repository findings ${finding.system ? `on ${line(finding.system.name, 60)}` : "without a system"} go to. ${ASK}`);
  const repository = await github.repository(name);
  if (repository.open && !flawtrail.settings.public) throw new Error(refusal(repository));
  if (repository.archived) throw new Error(`${repository.name} is archived, so nobody can create issues in it. ${ASK}`);
  if (!repository.issues) throw new Error(`Issues are switched off in ${repository.name}. Switch them on in its settings on GitHub, or choose another repository.`);
  return repository;
}

/** Makes the issue, or finds the one that is there, and saves it on the finding. `left`: what GitHub didn't take. */
export async function issueFor(finding: FindingDetail, github: Issues, flawtrail: Flawtrail): Promise<{ issue: Issue; made: boolean; left: string }> {
  const at = { finding: finding.id };
  const save = async (issue: Issue, made: boolean, details: boolean, left = "") => {
    const { id, number, repository } = issue;
    await flawtrail.storage.set("issue", { ticket: issue.url, id, number, repository, ours: true, details, open: issue.open } satisfies Kept, at);
    try {
      await flawtrail.findings.update(finding.id, { ticket: issue.url });
    } catch (e) {
      throw new Error(`${where(issue)} is on GitHub, but Flawtrail couldn't save it on the finding: ${(e as Error).message} Try again to link it.`);
    }
    for (const key of ["problem", "lost"]) await flawtrail.storage.delete(key, at);
    return { issue, made, left };
  };

  // Changes nothing, but fails when this person may not set a ticket. Better
  // now than after GitHub made an issue.
  await flawtrail.findings.update(finding.id, {});

  // Two runs can get here together. Only one of them goes on.
  if (!(await flawtrail.storage.add("making", true, { ...at, ttl: BUSY_SECONDS }))) throw new Error("An issue for this finding is being created right now. Look again in a few minutes.");
  try {
    const kept = await flawtrail.storage.get<Kept>("issue", at);
    const known = kept?.ours && (await issueAt(kept, kept, kept.ticket, github));
    if (known) return await save(known, false, kept.details);

    const repository = await repositoryFor(finding, github, flawtrail);
    const lost = (await flawtrail.storage.get("lost", at)) ? await github.marked(repository.name, markOf(finding)) : null;
    if (lost) return await save(lost, false, !repository.open);

    await flawtrail.storage.set("lost", true, at);
    const { issue, left } = await create(finding, repository.name, repository.open, github, flawtrail).catch(async (e) => {
      // After a clear no there is nothing to look for.
      if (e instanceof GitHubError && e.refused) await flawtrail.storage.delete("lost", at);
      throw e;
    });
    return await save(issue, true, !repository.open, left);
  } finally {
    await flawtrail.storage.delete("making", at);
  }
}

const names = (setting: unknown, most: number) => [...new Set(String(setting ?? "").split(",").map((s) => line(s, 50)).filter(Boolean))].slice(0, most);

async function create(finding: FindingDetail, repository: string, open: boolean, github: Issues, flawtrail: Flawtrail): Promise<{ issue: Issue; left: string }> {
  const text = open ? bare(finding) : full(finding, flawtrail.settings.content === "full");
  // The severity says something about the finding, so it isn't for everybody either.
  const labels = names(flawtrail.settings.labels, 20)
    .filter((l) => !open || !l.includes("{severity}"))
    .map((l) => l.replaceAll("{severity}", finding.severity));
  const assignees = names(flawtrail.settings.assignees, 10).map((a) => a.replace(/^@/, ""));

  // Somebody who left would keep every issue from being made.
  const issue = await github.create(repository, { ...text, labels, assignees }).catch((e) => {
    if (assignees.length && e instanceof GitHubError && e.status === 422 && e.fields.some((f) => /^assignees?$/.test(f))) return github.create(repository, { ...text, labels, assignees: [] });
    throw e;
  });
  // GitHub also leaves out quietly what this token may not set.
  const has = (list: string[], name: string) => list.some((x) => x.toLowerCase() === name.toLowerCase());
  const gone = [...labels.filter((l) => !has(issue.labels, l)).map((l) => `the label ${l}`), ...assignees.filter((a) => !has(issue.assignees, a)).map((a) => `${a} as assignee`)];
  return { issue, left: gone.length ? `GitHub didn't take ${gone.slice(0, 3).join(", ")}${gone.length > 3 ? ` and ${gone.length - 3} more` : ""}.` : "" };
}
