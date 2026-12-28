import type { Flawtrail } from "@flawtrail/plugin-kit";
import { paragraph, text, type Node } from "./markdown.ts";
import { toWiki } from "./wiki.ts";

// Everything that is sent to Jira. Cloud (REST v3) and Data Center (REST v2)
// differ in how you sign in, how long text is written and how you search.
//
// https://developer.atlassian.com/cloud/jira/platform/rest/v3/
// https://developer.atlassian.com/server/jira/platform/rest/

export interface Issue {
  id: string;
  key: string;
  status: string;
  /** Jira's own three groups of statuses, the same in every workflow. */
  stage: "new" | "indeterminate" | "done" | string;
  resolution: string;
  assignee: string;
}
interface RawIssue {
  id: string;
  key: string;
  fields: { status: { name: string; statusCategory: { key: string } }; resolution?: { name: string } | null; assignee?: { displayName: string } | null };
}
export type Jira = ReturnType<typeof connect>;

export class JiraError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
  /** Jira said no, so nothing was made or changed. After anything else nobody knows. */
  get refused() {
    return this.status >= 400 && this.status < 500 && this.status !== 408;
  }
}

const ASK = "An administrator checks this in Settings → Plugins.";
const REASONS: Record<number, string> = {
  400: "Jira refused this.",
  401: `Jira doesn't accept the account or the token. ${ASK}`,
  403: "The Jira account isn't allowed to do this. A Jira administrator can change that.",
  404: `Jira can't find this, or its account may not see it. ${ASK}`,
  429: "Jira is getting too many requests. Try again in a few minutes.",
};
/** Room for a finding's text in Jira's own limit of 32,767 characters. */
const LONGEST = 30_000;
/** Jira Cloud gives 100 issues at a time without conditions. */
const BATCH = 100;
const KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
const FIELDS = ["status", "resolution", "assignee"];

/** One line of someone else's text, not longer than this. */
export const line = (value: unknown, longest: number) => {
  const s = String(value ?? "").toWellFormed().replace(/\s+/g, " ").trim();
  return s.length > longest ? `${s.slice(0, longest - 1).toWellFormed()}…` : s;
};

export function connect(flawtrail: Flawtrail) {
  const setting = (key: string) => String(flawtrail.settings[key] ?? "").trim();
  const cloud = setting("kind") === "cloud";
  // People paste the address of the page they have open. Jira Cloud is always
  // at the root; Data Center can be in a folder.
  const site = cloud ? new URL(setting("site")).origin : setting("site");
  const api = `${site}/rest/api/${cloud ? 3 : 2}`;
  const project = setting("project").toUpperCase();
  const email = setting("email");
  if (cloud && !email) throw new Error("Jira Cloud needs the email address of the account. An administrator fills it in under Settings → Plugins.");

  async function request<T>(path: string, body?: unknown): Promise<T> {
    const answer = await flawtrail.fetch(api + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { accept: "application/json" },
      body,
      auth: cloud ? { basic: [email, "token"] } : { bearer: "token" },
      timeout: 12,
    });
    let json: unknown;
    try {
      json = answer.json();
    } catch {
      json = null;
    }
    if (!answer.ok) throw new JiraError([REASONS[answer.status] ?? `Jira answered with status ${answer.status}.`, said(json)].filter(Boolean).join(" "), answer.status);
    if (!json || typeof json !== "object") throw new JiraError(`The site address answers, but not like Jira. ${ASK}`, answer.status);
    return json as T;
  }

  const write = (nodes: Node[]) => (cloud ? { type: "doc", version: 1, content: nodes } : toWiki(nodes));
  /** As much as fits. */
  function fit(nodes: Node[]): Node[] {
    let left = LONGEST;
    const end = nodes.findIndex((n) => (left -= (cloud ? JSON.stringify(n) : toWiki([n])).length + 2) < 0);
    return end < 0 ? nodes : [...nodes.slice(0, end), paragraph(text("The rest didn't fit. It is in Flawtrail."))];
  }

  async function issue(idOrKey: string): Promise<Issue | null> {
    try {
      return read(await request<RawIssue>(`/issue/${encodeURIComponent(idOrKey)}?fields=${FIELDS.join(",")}`));
    } catch (e) {
      if (e instanceof JiraError && e.status === 404) return null;
      throw e;
    }
  }

  /**
   * Data Center has only the search, and one deleted key fails all of it. So a
   * search that is refused is done again in halves, down to the key at fault.
   */
  async function search(ids: string[]): Promise<RawIssue[]> {
    try {
      const jql = `issue in (${ids.join(",")})`;
      return (await request<{ issues: RawIssue[] }>("/search", { jql, fields: FIELDS, maxResults: ids.length, validateQuery: false })).issues;
    } catch (e) {
      if (!(e instanceof JiraError) || e.status !== 400) throw e;
      if (ids.length === 1) return [];
      const half = Math.ceil(ids.length / 2);
      return [...(await search(ids.slice(0, half))), ...(await search(ids.slice(half)))];
    }
  }

  return {
    project,
    browse: (key: string) => `${site}/browse/${key}`,

    /** The key someone typed on a finding, when it is a ticket in this Jira. Other trackers have keys like it. */
    keyIn(ticket: string): string | null {
      const at = `${site}/browse/`;
      const key = ticket.startsWith(at) ? ticket.slice(at.length).replace(/[/?#].*/, "") : ticket.toUpperCase();
      return KEY.test(key) && (ticket.startsWith(at) || key.startsWith(`${project}-`)) ? key : null;
    },

    issue,

    /** Many at once, by id or key. What was deleted, or can't be seen, isn't there. */
    async issues(ids: string[]): Promise<Map<string, Issue>> {
      const found = new Map<string, Issue>();
      const all = [...new Set(ids)];
      for (let i = 0; i < all.length; i += BATCH) {
        const some = all.slice(i, i + BATCH);
        const issues = cloud ? (await request<{ issues: RawIssue[] }>("/issue/bulkfetch", { issueIdsOrKeys: some, fields: FIELDS })).issues : await search(some);
        for (const raw of issues) for (const name of [raw.id, raw.key]) found.set(name, read(raw));
      }
      return found;
    },

    /** The issue with this label, if there is one. */
    async labelled(label: string): Promise<Issue | null> {
      const { issues } = await request<{ issues: { id: string }[] }>(cloud ? "/search/jql" : "/search", { jql: `labels = "${label}" ORDER BY created ASC`, fields: ["status"], maxResults: 1 });
      return issues[0] ? issue(issues[0].id) : null;
    },

    async create(o: { title: string; labels: string[]; content: Node[] }): Promise<{ id: string; key: string }> {
      const made = await request<{ id?: string; key?: string }>("/issue", {
        fields: { project: { key: project }, issuetype: { name: setting("type") }, summary: line(o.title, 250), labels: o.labels, description: write(fit(o.content)) },
      });
      if (!made.id || !made.key) throw new JiraError("Jira didn't say which ticket it created.", 200);
      return { id: made.id, key: made.key };
    },

    async comment(id: string, content: Node[]): Promise<void> {
      await request(`/issue/${encodeURIComponent(id)}/comment`, { body: write(content) });
    },
  };
}

const read = ({ id, key, fields: f }: RawIssue): Issue => ({ id, key, status: line(f.status.name, 60), stage: f.status.statusCategory.key, resolution: line(f.resolution?.name, 60), assignee: line(f.assignee?.displayName, 100) });

/** Jira's own words about what is wrong. */
function said(json: unknown): string {
  const { errorMessages = [], errors = {} } = (json ?? {}) as { errorMessages?: string[]; errors?: Record<string, string> };
  return line([...errorMessages, ...Object.entries(errors).map(([field, message]) => `${field}: ${message}`)].join(" "), 200);
}
