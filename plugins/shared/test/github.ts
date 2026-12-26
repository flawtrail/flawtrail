import { createServer } from "node:http";
import type { FakeRequest, FakeResponse } from "@flawtrail/plugin-kit/testing";

// A small GitHub that remembers what it was told, for the tests of the plugins
// that talk to it. It pages, sorts, redirects and refuses like the real one.

export interface FakeIssue {
  id: number;
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  reason: string | null;
  labels: string[];
  assignees: string[];
  created: number;
  updated: number;
  pull?: boolean;
}
export interface FakePull {
  id: number;
  number: number;
  title: string;
  state: "open" | "closed";
  draft: boolean;
  mergedAt: string | null;
}
export interface FakeRepository {
  id: number;
  name: string;
  visibility: "private" | "public" | "internal";
  issuesOn: boolean;
  archived: boolean;
  /** Who can be an assignee. */
  people: string[];
  issues: FakeIssue[];
  comments: { number: number; body: string }[];
  pulls: FakePull[];
  /** Branches ("heads/main"), tags ("tags/v1") and the commit each is at. */
  refs: Record<string, string>;
  commits: Record<string, { message: string; date: string; files: Record<string, string> }>;
}

const START = Date.parse("2026-01-02T09:00:00.000Z");
const at = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

export function github({ site = "https://github.com", now = () => Date.now() }: { site?: string; now?: () => number } = {}) {
  const api = site === "https://github.com" ? "https://api.github.com" : `${site}/api/v3`;
  const repositories: FakeRepository[] = [];
  /** Old names. */
  const renamed = new Map<string, FakeRepository>();
  let ids = 1000;

  const it = {
    site,
    api,
    repositories,
    /** What the token may do. */
    rights: { issues: "write", contents: "read", pull_requests: "read" } as Record<string, string | undefined>,
    /** Requests that made or changed something. */
    writes: [] as { method: string; path: string; body: unknown }[],
    /** Answers instead of GitHub when it gives something back. */
    instead: (_r: FakeRequest): FakeResponse | undefined | void => undefined,

    repository(name: string, o: Partial<FakeRepository> = {}): FakeRepository {
      const r: FakeRepository = { id: ++ids, name, visibility: "private", issuesOn: true, archived: false, people: ["octocat"], issues: [], comments: [], pulls: [], refs: {}, commits: {}, ...o };
      repositories.push(r);
      return r;
    },
    rename(r: FakeRepository, name: string) {
      renamed.set(r.name.toLowerCase(), r);
      r.name = name;
    },
    issue(r: FakeRepository, o: Partial<FakeIssue> = {}): FakeIssue {
      const number = o.number ?? r.issues.length + r.pulls.length + 1;
      const made: FakeIssue = { id: ++ids, number, title: `Issue ${number}`, body: "", state: "open", reason: null, labels: [], assignees: [], created: now(), updated: now(), ...o };
      r.issues.push(made);
      return made;
    },
    close(i: FakeIssue, reason: string | null = "completed") {
      Object.assign(i, { state: "closed", reason, updated: now() });
    },
    pull(r: FakeRepository, o: Partial<FakePull> = {}): FakePull {
      const made: FakePull = { id: ++ids, number: r.issues.length + r.pulls.length + 1, title: "A pull request", state: "open", draft: false, mergedAt: null, ...o };
      r.pulls.push(made);
      return made;
    },
    merge(p: FakePull, when = now()) {
      Object.assign(p, { state: "closed", mergedAt: at(when) });
    },
    /** A commit with these files, and the branches and tags that are at it. */
    commit(r: FakeRepository, sha: string, files: Record<string, string>, refs: string[] = [], message = "A commit\n\nWith more words.") {
      r.commits[sha] = { message, date: at(START), files };
      for (const ref of refs) r.refs[ref] = sha;
    },

    fetch(r: FakeRequest): FakeResponse {
      const other = it.instead(r);
      if (other) return other;
      if (!r.url.startsWith(`${api}/`)) throw new Error(`Not an address of this GitHub: ${r.url}`);
      const url = new URL(r.url);
      const [root, ...rest] = url.pathname.slice(new URL(`${api}/`).pathname.length).split("/");
      const body = JSON.parse(r.body ?? "null");
      if (r.headers["x-github-api-version"] !== "2022-11-28") return { status: 410, body: { message: "This version of the API is no longer supported." } };
      if (root === "user" && rest[0] === "repos") return { body: repositories.map((x) => showRepository(x)) };

      let found: FakeRepository | undefined;
      let path = rest;
      if (root === "repositories") [found, path] = [repositories.find((x) => String(x.id) === rest[0]), rest.slice(1)];
      else if (root === "repos") {
        const name = `${rest[0]}/${rest[1]}`.toLowerCase();
        path = rest.slice(2);
        found = repositories.find((x) => x.name.toLowerCase() === name);
        const old = !found && renamed.get(name);
        if (old) return { status: r.method === "GET" ? 301 : 307, headers: { location: `${api}/repositories/${old.id}${path.map((p) => `/${p}`).join("")}${url.search}` }, body: { message: "Moved Permanently" } };
      }
      if (!found) return missing;
      if (r.method !== "GET") it.writes.push({ method: r.method, path: url.pathname, body });
      return answer(found, path, r, body, url.searchParams);
    },
  };

  const missing: FakeResponse = { status: 404, body: { message: "Not Found", documentation_url: "https://docs.github.com/rest" } };
  const lacks = (needs: string): FakeResponse => ({ status: 403, headers: { "x-accepted-github-permissions": needs }, body: { message: "Resource not accessible by personal access token" } });
  const invalid = (...errors: { field: string; code: string }[]): FakeResponse => ({ status: 422, body: { message: "Validation Failed", errors: errors.map((e) => ({ resource: "Issue", ...e })) } });
  const showRepository = (r: FakeRepository) => ({ id: r.id, full_name: r.name, private: r.visibility !== "public", visibility: r.visibility, has_issues: r.issuesOn, archived: r.archived, default_branch: "main" });
  const showIssue = (r: FakeRepository, i: FakeIssue) => ({
    id: i.id,
    number: i.number,
    title: i.title,
    body: i.body,
    html_url: `${site}/${r.name}/issues/${i.number}`,
    state: i.state,
    state_reason: i.reason,
    labels: i.labels.map((name) => ({ name })),
    assignees: i.assignees.map((login) => ({ login })),
    created_at: at(i.created),
    updated_at: at(i.updated),
    ...(i.pull && { pull_request: {} }),
  });
  const showPull = (r: FakeRepository, p: FakePull) => ({ id: p.id, number: p.number, title: p.title, state: p.state, draft: p.draft, merged: !!p.mergedAt, merged_at: p.mergedAt, html_url: `${site}/${r.name}/pull/${p.number}` });

  function answer(r: FakeRepository, [what, ...more]: string[], { method, headers }: FakeRequest, body: Record<string, unknown>, q: URLSearchParams): FakeResponse {
    const may = (right: string, level: "read" | "write") => it.rights[right] === "write" || (level === "read" && (it.rights[right] === "read" || r.visibility === "public"));
    if (!what) return { body: showRepository(r) };
    if (what === "issues") {
      if (!may("issues", method === "GET" ? "read" : "write")) return lacks(method === "GET" ? "issues=read" : "issues=write; pull_requests=write");
      if (!r.issuesOn) return { status: 410, body: { message: "Issues has been disabled in this repository." } };
      if (r.archived && method !== "GET") return { status: 403, headers: { "x-accepted-github-permissions": "issues=write" }, body: { message: "Repository was archived so is read-only." } };
      const [number, comments] = more;
      if (!number && method === "POST") {
        if (!String(body.title).trim()) return invalid({ field: "title", code: "missing_field" });
        const { title, body: text, labels, assignees } = body as { title: string; body: string; labels: string[]; assignees: string[] };
        if (assignees.some((a) => !r.people.includes(a))) return invalid({ field: "assignees", code: "invalid" });
        return { status: 201, body: showIssue(r, it.issue(r, { title, body: text, labels, assignees })) };
      }
      if (!number) {
        const [size, page, since] = [Number(q.get("per_page")), Number(q.get("page") ?? 1), Date.parse(q.get("since") ?? "") || 0];
        const by = q.get("sort") === "updated" ? "updated" : "created";
        const sorted = r.issues.filter((i) => i.updated >= since).sort((a, b) => (a[by] - b[by] || a.id - b.id) * (q.get("direction") === "asc" ? 1 : -1));
        return { body: sorted.slice((page - 1) * size, page * size).map((i) => showIssue(r, i)) };
      }
      const issue = r.issues.find((i) => i.number === Number(number));
      if (!issue) return missing;
      if (comments) {
        r.comments.push({ number: issue.number, body: String(body.body) });
        return { status: 201, body: { id: 1 } };
      }
      if (method === "PATCH") Object.assign(issue, { state: body.state, reason: body.state_reason, updated: now() });
      return { body: showIssue(r, issue) };
    }
    if (what === "pulls") {
      if (!may("pull_requests", "read")) return lacks("pull_requests=read");
      if (!more.length) return { body: r.pulls.map((p) => showPull(r, p)) };
      const pull = r.pulls.find((p) => p.number === Number(more[0]));
      return pull ? { body: showPull(r, pull) } : missing;
    }
    if (!may("contents", "read")) return lacks("contents=read");
    /** The commit with this name, as GitHub reads one. */
    const shaOf = (ref: string) => {
      const name = decodeURIComponent(ref);
      return r.refs[name] ?? r.refs[`heads/${name}`] ?? r.refs[`tags/${name}`] ?? Object.keys(r.commits).find((sha) => name.length >= 7 && sha.startsWith(name));
    };
    if (what === "branches") return { body: Object.entries(r.refs).filter(([ref]) => ref.startsWith("heads/")).map(([ref, sha]) => ({ name: ref.slice(6), commit: { sha } })) };
    if (what === "commits") {
      const sha = shaOf(more.join("/"));
      if (!sha) return { status: 422, body: { message: `No commit found for SHA: ${more.join("/")}` } };
      if (headers.accept === "application/vnd.github.sha") return { body: sha };
      const { message, date } = r.commits[sha]!;
      return { body: { sha, html_url: `${site}/${r.name}/commit/${sha}`, commit: { message, author: { name: "Ada", date } } } };
    }
    if (what === "contents") {
      const files = r.commits[shaOf(q.get("ref") ?? "main") ?? ""]?.files;
      const path = more.map(decodeURIComponent).join("/");
      if (!files) return missing;
      if (path in files) return { body: files[path] };
      const inside = Object.keys(files).filter((f) => !path || f.startsWith(`${path}/`));
      if (!inside.length) return missing;
      const names = new Set(inside.map((f) => f.slice(path ? path.length + 1 : 0).split("/")[0]!));
      return { body: [...names].map((name) => ({ name, path: [path, name].filter(Boolean).join("/"), type: [path, name].filter(Boolean).join("/") in files ? "file" : "dir", _links: {} })) };
    }
    return missing;
  }
  return it;
}
export type FakeGitHub = ReturnType<typeof github>;

/** Answers over the network, for Flawtrail itself in a browser test. `site` of this GitHub is http://localhost:<port>. */
export async function serve(it: FakeGitHub, tokens: Set<string | undefined> = new Set()) {
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    tokens.add(req.headers.authorization);
    const r = it.fetch({ url: it.site + req.url!, method: req.method!, headers: req.headers as Record<string, string>, body: body || null, secrets: [] });
    res.writeHead(r.status ?? 200, { "content-type": "application/json", ...r.headers }).end(typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? null));
  });
  await new Promise<void>((done) => server.listen(Number(new URL(it.site).port), done));
  return { tokens, close: () => new Promise<void>((done) => (server.closeAllConnections(), server.close(() => done()))) };
}
