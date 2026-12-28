import type { FakeRequest, FakeResponse } from "@flawtrail/plugin-kit/testing";

// A small HackerOne and a small Bugcrowd, as a hacker sees them. The
// programmes, people and vulnerabilities in them are made up.

const DAY = 86_400_000;
export const daysAgo = (days: number, minutes = 0) => new Date(Date.now() - days * DAY - minutes * 60_000).toISOString();

export interface HackerOneReport {
  id: string;
  handle: string;
  title: string;
  state: string;
  sent: string;
  text: string;
  impact: string;
  /** What the last ones wrote and did, the newest first, as HackerOne gives them. */
  activities: { id: string; type: string; by: string; at: string; message?: string; internal?: boolean; bounty_amount?: string }[];
  severity: { rating: string; author_type: string } | null;
  bounties: { awarded_amount: string; awarded_currency?: string; at: string }[];
  closed: string | null;
}
const NAMES: Record<string, string> = { "kelpie-pay": "Kelpie Pay", mossgate: "Mossgate", fernlight: "Fernlight" };

export function hackerone() {
  const reports: HackerOneReport[] = [];
  const it = {
    reports,
    /** What was submitted here. */
    received: [] as Record<string, unknown>[],
    scopes: [
      { asset_type: "WILDCARD", asset_identifier: "*.kelpie.example", eligible_for_bounty: true, eligible_for_submission: true, instruction: "Our shops", max_severity: "critical" },
      { asset_type: "URL", asset_identifier: "blog.kelpie-news.example", eligible_for_bounty: false, eligible_for_submission: false, instruction: "Run by somebody else" },
    ] as { asset_type: string; asset_identifier: string; eligible_for_bounty: boolean; eligible_for_submission: boolean; instruction?: string | null; max_severity?: string }[],
    weaknesses: [
      { id: "60", name: "Insecure Direct Object Reference (IDOR)", external_id: "cwe-639" },
      { id: "75", name: "Improper Authorization", external_id: "cwe-285" },
      { id: "67", name: "SQL Injection", external_id: "cwe-89" },
    ],
    /** Answers instead of HackerOne when it gives something back. */
    instead: (_r: FakeRequest): FakeResponse | undefined | void => undefined,
    add(r: Partial<HackerOneReport> = {}): HackerOneReport {
      reports.push({ id: String(2_900_100 + reports.length), handle: "kelpie-pay", title: `Report ${reports.length + 1}`, state: "new", sent: daysAgo(10), text: "Text", impact: "", activities: [], severity: null, bounties: [], closed: null, ...r });
      return reports.at(-1)!;
    },
    say(r: HackerOneReport, message: string, by = "kelpie-anna", more: Partial<HackerOneReport["activities"][number]> = {}) {
      r.activities.unshift({ id: `${r.id}${r.activities.length + 1}`, type: "activity-comment", by, at: new Date().toISOString(), message, ...more });
    },
    fetch(r: FakeRequest): FakeResponse {
      const other = it.instead(r);
      if (other) return other;
      const url = new URL(r.url);
      const path = url.pathname.replace("/v1/hackers", "");
      const [page, size] = [Number(url.searchParams.get("page[number]") ?? 1), Number(url.searchParams.get("page[size]") ?? 25)];
      const paged = (all: unknown[]) => ({ body: { data: all.slice((page - 1) * size, page * size), links: page * size < all.length ? { next: "https://api.hackerone.com/v1/next" } : {} } });
      const missing = { status: 404, body: { errors: [{ status: 404, title: "Not Found" }] } };
      if (path === "/me/reports") return paged(reports.map((x) => show(x, false)));
      if (path === "/reports" && r.method === "POST") {
        const { attributes } = JSON.parse(r.body!).data;
        it.received.push(attributes);
        const made = it.add({ handle: attributes.team_handle, title: attributes.title, text: attributes.vulnerability_information, sent: new Date().toISOString() });
        return { status: 201, body: { data: { id: made.id, type: "report", attributes: {} } } };
      }
      const one = /^\/reports\/(\d+)$/.exec(path);
      if (one) {
        const found = reports.find((x) => x.id === one[1]);
        return found ? { body: { data: show(found, true) } } : missing;
      }
      const [, handle, rest = ""] = /^\/programs\/([^/]+)(\/.+)?$/.exec(path) ?? [];
      if (!handle || !NAMES[handle]) return missing;
      if (rest === "/structured_scopes") return paged(it.scopes.map((attributes, i) => ({ id: String(10 + i), attributes })));
      if (rest === "/weaknesses") return paged(it.weaknesses.map(({ id, ...attributes }) => ({ id, attributes })));
      return { body: { id: "1", type: "program", attributes: { handle, name: NAMES[handle], policy: "Test only with your own shops.", submission_state: "open" } } };
    },
  };
  const show = (r: HackerOneReport, full: boolean) => {
    const last = (theirs: boolean) => r.activities.find((a) => (a.by !== "aisha") === theirs)?.at ?? null;
    return {
      id: r.id,
      type: "report",
      attributes: { title: r.title, state: r.state, created_at: r.sent, submitted_at: r.sent, vulnerability_information: r.text, impact: r.impact, closed_at: r.closed, last_program_activity_at: last(true), last_reporter_activity_at: last(false), bounty_awarded_at: r.bounties.at(-1)?.at ?? null },
      relationships: {
        program: { data: { id: "1", attributes: { handle: r.handle, name: NAMES[r.handle] } } },
        reporter: { data: { id: "2", attributes: { username: "aisha" } } },
        ...(full && {
          ...(r.severity && { severity: { data: { id: "3", attributes: r.severity } } }),
          bounties: { data: r.bounties.map(({ at, ...b }, i) => ({ id: String(i), attributes: { ...b, created_at: at } })) },
          activities: { data: r.activities.map((a) => ({ id: a.id, type: a.type, attributes: { message: a.message ?? "", internal: !!a.internal, created_at: a.at, updated_at: a.at, bounty_amount: a.bounty_amount }, relationships: { actor: { data: { id: "9", attributes: { username: a.by } } } } })) },
        }),
      },
    };
  };
  return it;
}

export interface Submission {
  id: string;
  engagement: string;
  title: string;
  state: string;
  severity: string | null;
  needsAction: boolean;
  /** null: only begun. */
  sent: string | null;
  activities: { id: string; key: string; by: string; at: string }[];
}
export const BRINEFOX = "0b8f5c1e-2f4e-4f8e-9f0a-1c2d3e4f5a6b";

export function bugcrowd() {
  const submissions: Submission[] = [];
  const it = {
    submissions,
    scope: {
      in_scope: [{ id: "t1", type: "website", value: "https://app.brinefox.example", description: "The app", categories: [], reward_range: { p1: { min_cents: 400_000, max_cents: 700_000 }, p5: null } }] as { id: string; type: string; value: string; description?: string; categories?: string[]; reward_range?: Record<string, { min_cents: number; max_cents: number } | null> }[],
      out_of_scope: [{ type: "website", value: "status.brinefox.example", reason: "Not ours" }],
    },
    instead: (_r: FakeRequest): FakeResponse | undefined | void => undefined,
    add(s: Partial<Submission> = {}): Submission {
      submissions.push({ id: `7c1e04a2-0000-4000-8000-${String(submissions.length + 1).padStart(12, "0")}`, engagement: BRINEFOX, title: `Submission ${submissions.length + 1}`, state: "new", severity: null, needsAction: false, sent: daysAgo(10), activities: [], ...s });
      return submissions.at(-1)!;
    },
    fetch(r: FakeRequest): FakeResponse {
      const other = it.instead(r);
      if (other) return other;
      const url = new URL(r.url);
      const path = url.pathname.replace("/v1", "");
      const [limit, offset] = [Number(url.searchParams.get("limit") ?? 20), Number(url.searchParams.get("offset") ?? 0)];
      const lastOf = (s: Submission) => s.activities[0]?.at ?? s.sent;
      if (path === "/engagements") return { body: { data: [{ id: BRINEFOX, type: "engagement", attributes: { code: "brinefox-mbb", name: "Brinefox", state: "in_progress", tagline: "" } }], pagination: { has_more: false } } };
      if (path === "/submissions")
        return { body: { data: submissions.slice(offset, offset + limit).map((s) => ({ id: s.id, engagement_id: s.engagement, title: s.title, state: s.state, severity: s.severity, needs_action: s.needsAction, last_activity_at: lastOf(s) })), pagination: { has_more: offset + limit < submissions.length } } };
      const found = submissions.find((s) => path === `/submissions/${s.id}`);
      if (found)
        return {
          body: {
            data: { id: found.id, attributes: { draft: !found.sent, engagement_id: found.engagement, title: found.title, state: found.state, severity: found.severity ?? "p3_moderate", submitted_at: found.sent, last_activity_at: lastOf(found), needs_your_action: found.needsAction } },
            included: found.activities.map((a) => ({ id: a.id, type: "submission_activity", attributes: { key: a.key, created_at: a.at, actor_type: a.by } })),
          },
        };
      const rest = path.replace(`/engagements/${BRINEFOX}`, "");
      if (rest === "") return { body: { data: { id: BRINEFOX, attributes: { code: "brinefox-mbb", name: "Brinefox", state: "in_progress" } } } };
      if (rest === "/scope")
        return {
          body: {
            ...it.scope,
            vrt_exclusions: [{ vrt_ids: [{ id: "server_security_misconfiguration.no_rate_limiting_on_form" }], exclusion_type: "out_of_scope", notes: "Known" }],
          },
        };
      if (rest === "/brief") return { body: { name: "Brinefox", description: "Use two accounts of your own.", targets_overview: "", additional_information: "" } };
      if (rest === "/announcements") return { body: { data: [{ attributes: { title: "New app", body: "It is out.", published_at: daysAgo(3) } }] } };
      return { status: 404, body: { errors: [{ detail: "Not found" }] } };
    },
  };
  return it;
}
