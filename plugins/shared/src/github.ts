import type { FetchResponse, Flawtrail } from "@flawtrail/plugin-kit";
import { ASK, PlatformError } from "./api.ts";
import { line } from "./text.ts";

// GitHub.com and GitHub Enterprise Server, for the plugins that talk to them.
// https://docs.github.com/en/rest

/** The version every supported GitHub Enterprise Server knows too. */
const VERSION = "2022-11-28";
const DOTCOM = ["github.com", "www.github.com", "api.github.com"];
/** Asking on after a no can get an account blocked, so every run of the plugin waits. */
const PAUSE = "pause";
const LONGEST_PAUSE = 2 * 3600;
const REPOSITORY = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;

export class GitHubError extends PlatformError {
  constructor(
    message: string,
    status: number,
    /** What GitHub didn't take, such as "assignees". */
    readonly fields: string[] = [],
  ) {
    super(message, status);
  }
  /** GitHub said no, so nothing was made or changed. After anything else nobody knows. */
  get refused() {
    return this.status >= 400 && this.status < 500 && this.status !== 408;
  }
}

export interface Repository {
  /** As it is called now. It answers to its old names too. */
  name: string;
  visibility: string;
  /** Everybody can read it: on GitHub.com the whole internet. */
  open: boolean;
  /** Issues are switched on. */
  issues: boolean;
  archived: boolean;
  /** Its default branch. */
  branch: string;
}
interface RawRepository {
  full_name?: unknown;
  private?: unknown;
  visibility?: unknown;
  has_issues?: unknown;
  archived?: unknown;
  default_branch?: unknown;
}
interface Request {
  method?: "GET" | "POST" | "PATCH";
  body?: unknown;
  accept?: string;
}
export type GitHub = ReturnType<typeof connect>;

/** The server in the settings: its address in the browser. */
export function siteOf(flawtrail: Flawtrail): string {
  const { host, origin } = new URL(String(flawtrail.settings.server ?? "").trim() || "https://github.com");
  if (/(^|\.)ghe\.com$/.test(host)) throw new Error(`Flawtrail can't work with GitHub at ${host} yet, only with GitHub.com and GitHub Enterprise Server.`);
  return DOTCOM.includes(host) ? "https://github.com" : origin;
}

export function connect(flawtrail: Flawtrail) {
  const site = siteOf(flawtrail);
  const api = site === "https://github.com" ? "https://api.github.com" : `${site}/api/v3`;
  let until: number | undefined;

  async function request(path: string, { method = "GET", body, accept = "application/vnd.github+json" }: Request = {}): Promise<FetchResponse> {
    until ??= (await flawtrail.storage.get<number>(PAUSE)) ?? 0;
    if (until > Date.now()) throw tooMany(until);
    let url = api + path;
    for (let moves = 0; ; moves++) {
      const answer = await flawtrail.fetch(url, { method, body, headers: { accept, "x-github-api-version": VERSION }, auth: { bearer: "token" }, timeout: 12 });
      if (answer.ok) return answer;
      // A repository that got another name. The token goes to the same server only.
      const to = answer.headers.location ?? "";
      if ([301, 302, 307, 308].includes(answer.status) && to.startsWith(`${api}/`) && moves < 3) {
        url = to;
        continue;
      }
      const seconds = pauseIn(answer);
      if (!seconds) throw explain(answer);
      until = Date.now() + seconds * 1000;
      await flawtrail.storage.set(PAUSE, until, { ttl: seconds });
      throw tooMany(until);
    }
  }

  async function json<T>(path: string, o?: Request): Promise<T> {
    const answer = await request(path, o);
    const value = parsed(answer);
    if (!value || typeof value !== "object") throw notGitHub(answer.status);
    return value as T;
  }

  return {
    site,
    request,
    json,

    async repository(name: string): Promise<Repository> {
      const r = await json<RawRepository>(`/repos/${name}`);
      if (typeof r.full_name !== "string" || !REPOSITORY.test(r.full_name)) throw notGitHub(200);
      // Without a clear "private" it counts as open.
      const open = r.private !== true || r.visibility === "public";
      return { name: r.full_name, visibility: open ? "public" : line(r.visibility ?? "private", 20), open, issues: r.has_issues !== false, archived: r.archived === true, branch: String(r.default_branch ?? "") };
    },
  };
}

const notGitHub = (status: number) => new GitHubError(`The server's address answers, but not like GitHub. ${ASK}`, status);

function tooMany(until: number): GitHubError {
  const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
  return new GitHubError(`GitHub is getting too many requests from this token. Try again in ${minutes === 1 ? "a minute" : `${minutes} minutes`}.`, 429);
}

/** How many seconds GitHub wants to be left alone; 0 when this wasn't about too many requests. */
function pauseIn({ status, headers, text }: FetchResponse): number {
  if (status !== 403 && status !== 429) return 0;
  const after = Number(headers["retry-after"]);
  const reset = headers["x-ratelimit-remaining"] === "0" ? Number(headers["x-ratelimit-reset"]) - Date.now() / 1000 : 0;
  const seconds = after > 0 ? after : reset > 0 ? reset : status === 429 || headers["x-ratelimit-remaining"] === "0" || /rate limit/i.test(text) ? 60 : 0;
  return Math.min(Math.ceil(seconds), LONGEST_PAUSE);
}

function parsed(answer: FetchResponse): unknown {
  try {
    return answer.json();
  } catch {
    return null;
  }
}

interface Said {
  message?: unknown;
  errors?: { field?: unknown; code?: unknown; message?: unknown }[];
}

function explain(answer: FetchResponse): GitHubError {
  const { status, headers } = answer;
  const { message, errors } = (parsed(answer) ?? {}) as Said;
  const wrong = Array.isArray(errors) ? errors.filter((e) => e && typeof e === "object") : [];
  const words = line([message, ...wrong.map((e) => e.message ?? `${String(e.field)}: ${String(e.code)}`)].filter((w) => typeof w === "string").join(" "), 200);
  // GitHub names the right it wants to see, also when something else is wrong.
  const needs = /not accessible/i.test(words) ? permissions(headers["x-accepted-github-permissions"] ?? "") : "";
  const reasons: Record<number, string> = {
    401: `GitHub doesn't accept the token. It may be wrong or expired. ${ASK}`,
    403: needs ? `The token may not do this. It needs ${needs}. ${ASK}` : "GitHub doesn't let the token do this.",
    404: "GitHub can't find this, or the token may not see it.",
    410: "GitHub says that this is gone.",
    422: "GitHub refused this.",
  };
  return new GitHubError([reasons[status] ?? `GitHub answered with status ${status}.`, words && !(status === 404 || needs) && `GitHub says: ${words}`].filter(Boolean).join(" "), status, wrong.map((e) => String(e.field)));
}

/** "issues=write" as it is called where people make a token. Of several ways, the first. */
function permissions(header: string): string {
  const all = [...header.split(";")[0]!.matchAll(/([a-z_]+)=(read|write|admin)/g)];
  return all.map(([, name, level]) => `“${name![0]!.toUpperCase()}${name!.slice(1).replace(/_/g, " ")}: ${level === "read" ? "Read-only" : level === "write" ? "Read and write" : "Admin"}”`).join(" and ");
}

// ── Addresses and the repositories in the settings ──

/** The parts of an address after the server, and what follows the #. null when it isn't on this GitHub. */
export function partsOf(address: string, site: string): { parts: string[]; hash: string } | null {
  let url: URL;
  let parts: string[];
  try {
    url = new URL(address.trim());
    parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  const here = url.origin === site || (site === "https://github.com" && url.origin === "https://www.github.com");
  return here && parts.every(isName) ? { parts, hash: url.hash.replace(/^#/, "") } : null;
}
/** Not a way up to another place, also not one that GitHub would only see later. */
export const isName = (part: string) => part !== "" && part !== "." && part !== ".." && !/[/\\\p{Cc}]/u.test(part);

export const isRepository = (name: string) => REPOSITORY.test(name);
export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** acme/portal, also when people paste its address. */
export function repositoryIn(text: string, site: string): string | null {
  const name = /^https?:/i.test(text.trim()) ? partsOf(text, site)?.parts.slice(0, 2).join("/") : text.trim();
  const clean = name?.replace(/\.git$/, "") ?? "";
  return isRepository(clean) ? clean : null;
}

/** One line in the settings: a repository, or all of an owner as acme/*, for one system or for all. */
export interface Rule {
  /** The key of a system; "" for all. */
  system: string;
  repository: string;
}

export function rulesIn(text: unknown, site: string): Rule[] {
  return String(text ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((given) => {
      const [, system = "", name = ""] = /^(?:([^=]*)=)?(.*)$/.exec(given)!;
      const all = /^([\w-]+)\/\*$/.exec(name.trim());
      const repository = all ? all[0] : repositoryIn(name, site);
      if (!repository || (given.includes("=") && !system.trim())) throw new Error(`“${line(given, 80)}” in the settings isn't a repository. Write it as acme/portal, or as PORTAL = acme/portal for one system. ${ASK}`);
      return { system: system.trim(), repository };
    });
}

/** Whether findings on this system may have something to do with this repository. A line that names it decides; acme/* is for the ones that no line names. */
export function allows(rules: Rule[], system: string | undefined, repository: string): boolean {
  const named = rules.filter((r) => same(r.repository, repository));
  const lines = named.length ? named : rules.filter((r) => same(r.repository, `${repository.split("/")[0]}/*`));
  return lines.some((r) => !r.system || same(r.system, system ?? ""));
}
