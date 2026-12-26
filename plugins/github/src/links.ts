import type { FindingDetail, FindingSummary, Flawtrail } from "@flawtrail/plugin-kit";
import { ASK, orNull, PlatformError } from "../../shared/src/api.ts";
import { allows, connect, GitHubError, rulesIn, same } from "../../shared/src/github.ts";
import { line } from "../../shared/src/text.ts";
import { picked, read, type Lines, type Target } from "./address.ts";

// What is linked to a finding, and what GitHub knows about it. Code itself is
// never stored: it is read from GitHub each time somebody looks.

export type PullState = "open" | "draft" | "merged" | "closed";
interface Common {
  repository: string;
  url: string;
  by: { id: string; name: string };
}
export interface CodeLink extends Common {
  kind: "code";
  sha: string;
  path: string;
  lines: Lines | null;
}
export interface PullLink extends Common {
  kind: "pull";
  number: number;
  /** GitHub's own number for it, which no other pull request ever has. */
  id: number;
  title: string;
  /** As it was when Flawtrail last acted on it. */
  state: PullState;
  merged: string | null;
}
export interface CommitLink extends Common {
  kind: "commit";
  sha: string;
  title: string;
}
export type Link = CodeLink | PullLink | CommitLink;
/** What a link leads to, before anybody linked it. */
export type Found = Omit<CodeLink, "by"> | Omit<PullLink, "by"> | Omit<CommitLink, "by">;
export type Pull = Pick<PullLink, "id" | "title" | "state" | "merged">;
export interface Excerpt {
  from: number;
  lines: string[];
  /** How many lines are left out. */
  more: number;
}
export type Links = ReturnType<typeof linksOf>;

const PREFIX = "link:";
const MOST_LINKS = 20;
/** Lines shown of one link, and of a whole file. */
const MOST_LINES = 80;
const FIRST_LINES = 30;
const LONGEST_LINE = 400;
/** Names in one list, a hundred at a time. */
const MOST_PAGES = 3;
const TWICE = "That is linked already.";
const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

export const short = (sha: string) => sha.slice(0, 7);
export const nameOf = (p: { repository: string; number: number }) => `${p.repository}#${p.number}`;
export const settled = (p: { state: PullState }) => p.state === "merged" || p.state === "closed";
export const isOpen = (f: FindingSummary) => f.released && (f.status === "open" || f.status === "in_progress");

/** null instead of an error when there is no such commit, branch or tag. */
const orNone = <T>(asked: Promise<T>) =>
  asked.catch((e) => {
    if (e instanceof PlatformError && [404, 409, 422].includes(e.status)) return null;
    throw e;
  });

export function linksOf(flawtrail: Flawtrail) {
  const github = connect(flawtrail);
  const { site, json, request } = github;
  const rules = rulesIn(flawtrail.settings.repositories, site);
  const may = (finding: FindingSummary, repository: string) => allows(rules, finding.system?.key, repository);
  const allowed = (finding: FindingSummary, repository: string) => {
    if (!may(finding, repository)) throw new Error(`${line(repository, 100)} isn't one of the repositories in the settings${finding.system ? " for this system" : ""}. ${ASK}`);
    return repository;
  };
  const inside = (path: string[]) => path.map(encodeURIComponent).join("/");

  async function commitOf(repository: string, ref: string): Promise<string | null> {
    if (SHA.test(ref)) return ref;
    const answer = await orNone(request(`/repos/${repository}/commits/${encodeURIComponent(ref)}`, { accept: "application/vnd.github.sha" }));
    const sha = answer?.text.trim() ?? null;
    if (sha !== null && !SHA.test(sha)) throw new GitHubError("GitHub gave an answer that Flawtrail can't read. Try again later.", 200);
    return sha;
  }

  /** The lines of a file; null when it isn't there. */
  async function file(repository: string, sha: string, path: string[]): Promise<string[] | null> {
    const answer = await orNull(request(`/repos/${repository}/contents/${inside(path)}?ref=${sha}`, { accept: "application/vnd.github.raw+json" }));
    if (!answer) return null;
    if (isFolder(answer.text)) throw new Error("That is a folder. Choose a file in it.");
    if (answer.text.includes("\0")) throw new Error("That file isn't text, so it has no lines to link.");
    const lines = answer.text.split(/\r\n|\n|\r/);
    if (lines.at(-1) === "") lines.pop();
    return lines;
  }

  async function code(repository: string, sha: string, path: string[], lines: Lines | null, found: string[]): Promise<Omit<CodeLink, "by">> {
    const name = path.join("/");
    if (lines && lines.to > found.length) throw new Error(`${line(name, 120)} has ${found.length} ${found.length === 1 ? "line" : "lines"} there, so it has no line ${lines.to}.`);
    // GitHub shows these as a page, which has no lines, unless it is told not to.
    const plain = lines && /\.(?:md|markdown|mdown|mkd|rst|adoc|asciidoc)$/i.test(name) ? "?plain=1" : "";
    const hash = lines ? `#L${lines.from}${lines.to > lines.from ? `-L${lines.to}` : ""}` : "";
    return { kind: "code", repository, sha, path: name, lines, url: `${site}/${repository}/blob/${sha}/${inside(path)}${plain}${hash}` };
  }

  async function pull(repository: string, number: number): Promise<Pull | null> {
    const p = await orNull(json<{ id?: unknown; title?: unknown; state?: unknown; draft?: unknown; merged_at?: unknown }>(`/repos/${repository}/pulls/${number}`));
    if (!p) return null;
    const merged = typeof p.merged_at === "string" && Number.isFinite(Date.parse(p.merged_at)) ? p.merged_at : null;
    return { id: Number(p.id), title: line(p.title, 200) || "Pull request", state: merged ? "merged" : p.state === "closed" ? "closed" : p.draft ? "draft" : "open", merged };
  }

  /** What a target is on GitHub, ready to be kept. */
  async function find(target: Target): Promise<Found> {
    const { kind, repository } = target;
    if (kind === "pull") {
      const p = await pull(repository, target.number);
      if (!p) throw new Error(`GitHub can't find ${repository}#${target.number}, or the token may not see it.`);
      return { kind, repository, number: target.number, ...p, url: `${site}/${repository}/pull/${target.number}` };
    }
    if (kind === "commit") {
      const c = await orNone(json<{ sha?: unknown; commit?: { message?: unknown } }>(`/repos/${repository}/commits/${target.ref}`));
      if (!c || typeof c.sha !== "string" || !SHA.test(c.sha)) throw new Error("GitHub can't find that commit, or the token may not see it.");
      return { kind, repository, sha: c.sha, title: line(String(c.commit?.message ?? "").split("\n")[0], 200) || "Commit", url: `${site}/${repository}/commit/${c.sha}` };
    }
    // Two names can both be the start: the tag "feature" and the branch "feature/search".
    for (let i = 1; i < target.rest.length; i++) {
      const sha = await commitOf(repository, target.rest.slice(0, i).join("/"));
      const path = target.rest.slice(i);
      const found = sha && (await file(repository, sha, path));
      if (found) return code(repository, sha, path, target.lines, found);
      if (sha === target.rest[0]) break;
    }
    throw new Error("GitHub can't find that file, or the token may not see it.");
  }

  /** What somebody wants to link to this finding. Says why when that can't be done. */
  async function look(finding: FindingSummary, given: { address: string } | Parameters<typeof picked>[0]): Promise<Found> {
    let found: Found;
    if ("address" in given) {
      const target = read(given.address, site);
      allowed(finding, target.repository);
      found = await find(target);
    } else {
      const { repository, ref, path, lines } = picked(given, site);
      allowed(finding, repository);
      const sha = await commitOf(repository, ref);
      const text = sha && (await file(repository, sha, path));
      if (!text) throw new Error(sha ? `${line(path.join("/"), 120)} isn't in ${line(ref, 60)}.` : `GitHub can't find ${line(ref, 60)} in ${repository}, or the token may not see it.`);
      found = await code(repository, sha, path, lines, text);
    }
    const kept = await flawtrail.storage.list(PREFIX, { finding: finding.id });
    if (kept.some((k) => k.key === keyOf(found))) throw new Error(TWICE);
    if (kept.length >= MOST_LINKS) throw new Error(`A finding can have ${MOST_LINKS} links. Remove one first.`);
    return found;
  }
  /** By its address, so the same thing is linked once. */
  const keyOf = (found: Found) => PREFIX + flawtrail.sha256(found.url.toLowerCase()).slice(0, 16);

  return {
    rules,
    may,
    look,
    pull,
    repository: github.repository,
    request,

    async all(finding: { id: string }): Promise<{ key: string; link: Link }[]> {
      return (await flawtrail.storage.list<Link>(PREFIX, { finding: finding.id })).map(({ key, value }) => ({ key, link: value })).reverse();
    },
    get: async (finding: { id: string }, key: string) => (key.startsWith(PREFIX) ? flawtrail.storage.get<Link>(key, { finding: finding.id }) : null),
    remove: (finding: { id: string }, key: string) => flawtrail.storage.delete(key, { finding: finding.id }),

    async add(finding: FindingDetail, by: { id: string; name: string }, given: Parameters<typeof look>[1]): Promise<Found> {
      const found = await look(finding, given);
      // Two people can do it at the same moment.
      if (!(await flawtrail.storage.add(keyOf(found), { ...found, by } satisfies Link, { finding: finding.id }))) throw new Error(TWICE);
      return found;
    },

    /** The lines of a link, as they were in its commit. */
    async excerpt(finding: FindingSummary, link: CodeLink): Promise<Excerpt> {
      const found = await file(allowed(finding, link.repository), link.sha, link.path.split("/"));
      if (!found) throw new Error("GitHub doesn't have this file any more, or the token may not see it.");
      const { from, to } = link.lines ?? { from: 1, to: found.length };
      const lines = found.slice(from - 1, Math.min(to, from - 1 + (link.lines ? MOST_LINES : FIRST_LINES)));
      return { from, lines: lines.map((l) => (l.length > LONGEST_LINE ? `${l.slice(0, LONGEST_LINE).toWellFormed()}…` : l)), more: to - from + 1 - lines.length };
    },

    /** What to choose from: repositories, then branches, then what is in a folder. */
    async browse(finding: FindingSummary, at: { repository: string; branch: string; folder: string }): Promise<string[]> {
      const pages = async (path: string) => {
        const found: Record<string, unknown>[] = [];
        for (let page = 1; page <= MOST_PAGES; page++) {
          const some = await json<Record<string, unknown>[]>(`${path}?per_page=100&page=${page}`);
          if (!Array.isArray(some)) break;
          found.push(...some);
          if (some.length < 100) break;
        }
        return found;
      };
      if (!at.repository) {
        const named = [...new Set(rules.map((r) => r.repository).filter((n) => !n.endsWith("/*")))];
        const listed = rules.some((r) => r.repository.endsWith("/*")) ? (await pages("/user/repos")).map((r) => String(r.full_name)) : [];
        return [...named, ...listed.filter((l) => !named.some((n) => same(n, l)))].filter((n) => may(finding, n)).sort((a, b) => a.localeCompare(b));
      }
      const repository = allowed(finding, at.repository);
      if (!at.branch) {
        const { branch } = await github.repository(repository);
        const names = (await pages(`/repos/${repository}/branches`)).map((b) => String(b.name));
        return [...new Set([branch, ...names])].filter(Boolean);
      }
      const folder = picked({ ...at, path: `${at.folder}/x`, lines: "" }, site).path.slice(0, -1);
      const entries = await orNone(json<{ name?: unknown; type?: unknown }[]>(`/repos/${repository}/contents/${inside(folder)}?ref=${encodeURIComponent(at.branch)}`));
      return Array.isArray(entries) ? entries.map((e) => [...folder, String(e.name)].join("/") + (e.type === "dir" ? "/" : "")) : [];
    },
  };
}

/** GitHub answers a folder with a list of what is in it, also when it was asked for a file. */
function isFolder(text: string): boolean {
  if (!text.startsWith("[")) return false;
  try {
    const all = JSON.parse(text) as unknown;
    return Array.isArray(all) && all.length > 0 && all.every((e) => typeof e === "object" && e !== null && "type" in e && "path" in e && "_links" in e);
  } catch {
    return false;
  }
}
