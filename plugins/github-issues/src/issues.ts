import type { Flawtrail } from "@flawtrail/plugin-kit";
import { orNull } from "../../shared/src/api.ts";
import { allows, connect, GitHubError, partsOf, repositoryIn, rulesIn, type Repository } from "../../shared/src/github.ts";
import { line } from "../../shared/src/text.ts";

// The issues of the repositories in the settings.
// https://docs.github.com/en/rest/issues

export interface Issue {
  id: number;
  number: number;
  /** Where it is now. */
  repository: string;
  url: string;
  open: boolean;
  /** Why it was closed: completed, not_planned or duplicate. */
  reason: string;
  assignees: string[];
  labels: string[];
  updated: string;
  body: string;
}
interface RawIssue {
  id: number;
  number: number;
  html_url: string;
  state: string;
  state_reason?: string | null;
  assignees?: { login?: string }[] | null;
  labels?: (string | { name?: string })[];
  updated_at: string;
  body?: string | null;
  pull_request?: unknown;
}
export interface Place {
  repository: string;
  number: number;
}
export type Issues = ReturnType<typeof issuesOf>;

const PER_PAGE = 100;
/** Pages of one repository in one look. The rest comes with the next one. */
const MOST_PAGES = 20;

export function issuesOf(flawtrail: Flawtrail) {
  const github = connect(flawtrail);
  const { site, json } = github;
  const rules = rulesIn(flawtrail.settings.repositories, site);
  const [fallback] = rulesIn(flawtrail.settings.repository, site);
  const everything = fallback ? [...rules, fallback] : rules;

  function read(raw: RawIssue): Issue | null {
    const parts = partsOf(String(raw.html_url), site)?.parts;
    // Pull requests come along in the lists of issues.
    if (raw.pull_request || !parts || !Number.isInteger(raw.id) || !Number.isInteger(raw.number)) return null;
    return {
      id: raw.id,
      number: raw.number,
      repository: parts.slice(0, 2).join("/"),
      url: raw.html_url,
      open: raw.state !== "closed",
      reason: String(raw.state_reason ?? ""),
      assignees: (raw.assignees ?? []).map((a) => line(a.login, 60)),
      labels: (raw.labels ?? []).map((l) => String(typeof l === "string" ? l : l.name)),
      updated: String(raw.updated_at),
      body: String(raw.body ?? ""),
    };
  }
  async function list(repository: string, query: Record<string, string>): Promise<RawIssue[]> {
    const all = await json<RawIssue[]>(`/repos/${repository}/issues?${new URLSearchParams({ state: "all", per_page: String(PER_PAGE), ...query }).toString()}`);
    if (!Array.isArray(all)) throw new GitHubError("GitHub gave an answer that Flawtrail can't read. Try again later.", 200);
    return all;
  }

  return {
    site,
    rules: everything,
    repository: github.repository,

    /** Where an issue for a finding on this system goes; null when the settings don't say. */
    target(system: string | undefined): string | null {
      const rule = rules.find((r) => r.system !== "" && r.system.toLowerCase() === system?.toLowerCase() && !r.repository.endsWith("/*"));
      return (rule ?? fallback)?.repository ?? null;
    },

    /** The issue somebody typed on a finding, by its address or as acme/portal#12. `followed`: the settings let findings on this system use that repository. */
    typed(ticket: string, system: string | undefined): (Place & { followed: boolean }) | null {
      const at = partsOf(ticket, site)?.parts;
      const [, name = "", number = ""] = at ? ["", at.slice(0, 2).join("/"), at[2] === "issues" ? (at[3] ?? "") : ""] : (/^([\w./-]+)#(\d+)$/.exec(ticket.trim()) ?? []);
      const repository = /^\d{1,10}$/.test(number) && repositoryIn(name, site);
      if (!repository) return null;
      const followed = allows(everything, system, repository);
      // Other trackers write their tickets like that too.
      return at || followed ? { repository, number: Number(number), followed } : null;
    },

    /** null when it isn't there any more, or can't be seen. */
    async issue({ repository, number }: Place): Promise<Issue | null> {
      const raw = await orNull(json<RawIssue>(`/repos/${repository}/issues/${number}`)).catch((e) => {
        if (e instanceof GitHubError && e.status === 410) return null;
        throw e;
      });
      return raw && read(raw);
    },

    /**
     * What happened since then, the oldest first, and up to when that is known.
     * GitHub sorts by the last change, so every page starts where the one
     * before it ended: an issue that changes meanwhile can't push another one
     * over the edge of a page.
     */
    async changed(repository: string, since: number): Promise<{ issues: Map<number, Issue>; until: number | null }> {
      const issues = new Map<number, Issue>();
      let page = 1;
      for (let asked = 0; asked < MOST_PAGES; asked++) {
        const found = await list(repository, { sort: "updated", direction: "asc", since: new Date(since).toISOString(), page: String(page) });
        for (const raw of found) {
          const issue = read(raw);
          if (issue) issues.set(issue.number, issue);
        }
        if (found.length < PER_PAGE) return { issues, until: null };
        const last = Date.parse(found.at(-1)!.updated_at) - 1000;
        if (last > since) [since, page] = [last, 1];
        else page++;
      }
      return { issues, until: since };
    },

    /** The newest issue that ends with this mark. */
    async marked(repository: string, mark: string): Promise<Issue | null> {
      const raw = (await list(repository, { sort: "created", direction: "desc" })).find((i) => String(i.body ?? "").trimEnd().endsWith(mark));
      return raw ? read(raw) : null;
    },

    async create(repository: string, issue: { title: string; body: string; labels: string[]; assignees: string[] }): Promise<Issue> {
      const made = read(await json<RawIssue>(`/repos/${repository}/issues`, { method: "POST", body: issue }));
      if (!made) throw new GitHubError("GitHub didn't say which issue it created.", 200);
      return made;
    },
    async comment({ repository, number }: Place, body: string): Promise<void> {
      await json(`/repos/${repository}/issues/${number}/comments`, { method: "POST", body: { body } });
    },
    async reopen({ repository, number }: Place): Promise<void> {
      await json(`/repos/${repository}/issues/${number}`, { method: "PATCH", body: { state: "open", state_reason: "reopened" } });
    },

    /** Fails when the token may not write issues. GitHub refuses one without a title only after it looked at the rights, so nothing is made. */
    async mayWrite(repository: string): Promise<void> {
      try {
        await json(`/repos/${repository}/issues`, { method: "POST", body: { title: "" } });
      } catch (e) {
        if (!(e instanceof GitHubError) || e.status !== 422) throw e;
      }
    },
  };
}

/** Everybody can read it, and nobody said that is fine. */
export const refusal = (r: Repository) => `${r.name} is a public repository, so everybody could read about the finding. An administrator can allow that in Settings → Plugins, or choose a private one.`;
