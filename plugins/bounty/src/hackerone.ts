import type { Flawtrail } from "@flawtrail/plugin-kit";
import { client, lastPart, orNull } from "../../shared/src/api.ts";
import { line } from "../../shared/src/text.ts";
import type { Asset, Details, Listed, Message, Platform, Programme, Rating, Scope, Stand } from "./platform.ts";
import { money, type Payment, SEVERITIES } from "./words.ts";

// HackerOne's API for hackers. It takes new reports, but has no way to answer
// a programme.
//
// https://api.hackerone.com/hacker-resources/

interface One<T> {
  data?: { id: string; type?: string; attributes: T } | null;
}
interface Many<T> {
  data?: { id: string; type?: string; attributes: T; relationships?: { actor?: One<{ username?: string; name?: string }> } }[];
  links?: { next?: string };
}
interface RawActivity {
  message?: string | null;
  internal?: boolean;
  automated_response?: boolean;
  created_at: string;
  updated_at?: string;
  bounty_amount?: string | null;
  bonus_amount?: string | null;
}
interface RawReport {
  id: string;
  attributes: {
    title?: string;
    state: string;
    created_at: string;
    submitted_at?: string | null;
    vulnerability_information?: string | null;
    impact?: string | null;
    closed_at?: string | null;
    last_reporter_activity_at?: string | null;
    last_program_activity_at?: string | null;
    bounty_awarded_at?: string | null;
  };
  relationships?: {
    program?: One<{ handle: string; name?: string }>;
    reporter?: One<{ username?: string }>;
    severity?: One<{ rating?: string; author_type?: string; cvss_vector_string?: string }>;
    weakness?: One<{ external_id?: string }>;
    structured_scope?: One<{ asset_identifier?: string }>;
    bounties?: Many<{ amount?: string | null; bonus_amount?: string | null; awarded_amount?: string | null; awarded_bonus_amount?: string | null; awarded_currency?: string | null; created_at?: string }>;
    activities?: Many<RawActivity>;
  };
}
interface RawProgram {
  attributes: { handle: string; name?: string; policy?: string | null; submission_state?: string | null };
}
interface RawScope {
  asset_type?: string;
  asset_identifier: string;
  eligible_for_bounty?: boolean;
  eligible_for_submission?: boolean;
  instruction?: string | null;
  max_severity?: string | null;
}

const STATES: Record<string, { word: string; stand: Stand }> = {
  new: { word: "New", stand: "new" },
  "pending-program-review": { word: "New", stand: "new" },
  "needs-more-info": { word: "Asked for more", stand: "asked" },
  triaged: { word: "Accepted", stand: "accepted" },
  retesting: { word: "Retesting", stand: "retest" },
  resolved: { word: "Resolved", stand: "resolved" },
  informative: { word: "Informative", stand: "closed" },
  duplicate: { word: "Duplicate", stand: "closed" },
  "not-applicable": { word: "Not applicable", stand: "closed" },
  spam: { word: "Spam", stand: "closed" },
};
const RATINGS: Record<string, Rating> = {
  critical: { severity: "critical", word: "Critical" },
  high: { severity: "high", word: "High" },
  medium: { severity: "medium", word: "Medium" },
  low: { severity: "low", word: "Low" },
  none: { severity: "info", word: "None" },
};
/** What somebody did, for the ones that say so without a word. */
const DEEDS: Record<string, string> = {
  "activity-bug-triaged": "Accepted it.",
  "activity-bug-needs-more-info": "Asked for more.",
  "activity-bug-new": "Set it back to new.",
  "activity-bug-reopened": "Opened it again.",
  "activity-bug-retesting": "Asks for a check of the fix.",
  "activity-bug-resolved": "Closed it as resolved.",
  "activity-bug-informative": "Closed it as informative.",
  "activity-bug-duplicate": "Closed it as a duplicate.",
  "activity-bug-not-applicable": "Closed it as not applicable.",
  "activity-bug-spam": "Closed it as spam.",
};
const PAID = ["activity-bounty-awarded", "activity-swag-awarded"];
/** What a list gives at most in one go. */
const PAGE = 100;
/** Programmes with more assets or weaknesses than this don't exist. */
const PAGES = 10;

const linkTo = (id: string) => `https://hackerone.com/reports/${encodeURIComponent(id)}`;

export function hackerone(flawtrail: Flawtrail): Platform {
  const request = client(flawtrail, "HackerOne", "https://api.hackerone.com/v1", { headers: { accept: "application/json" }, auth: { basic: [String(flawtrail.settings.hackeroneUser ?? "").trim(), "hackeroneToken"] } });
  const at = (handle: string, rest = "") => `/hackers/programs/${encodeURIComponent(handle)}${rest}`;

  async function all<T>(path: string): Promise<{ found: { id: string; attributes: T }[]; more: boolean }> {
    const found: { id: string; attributes: T }[] = [];
    for (let page = 1; page <= PAGES; page++) {
      const { data = [], links } = await request<Many<T>>(`${path}?page[number]=${page}&page[size]=${PAGE}`);
      found.push(...data);
      if (!links?.next) return { found, more: false };
    }
    return { found, more: true };
  }
  /** The document for one programme has come both with and without a "data" around it. */
  const readProgram = (handle: string) => orNull(request<{ data?: RawProgram } & Partial<RawProgram>>(at(handle))).then((p) => (p && (p.data ?? (p as RawProgram))) || null);

  function listed({ id, attributes: a, relationships: r = {} }: RawReport): Listed {
    const { word = line(a.state, 40), stand = "new" as Stand } = STATES[a.state] ?? {};
    const program = r.program?.data?.attributes;
    const severity = r.severity?.data?.attributes;
    return {
      id: String(id),
      programme: { id: program?.handle.toLowerCase() ?? "", name: line(program?.name || program?.handle, 100) },
      title: line(a.title, 300) || `HackerOne report ${id}`,
      word,
      stand,
      // The reporter's own rating is what we said ourselves.
      rating: (severity?.author_type !== "User" && RATINGS[severity?.rating ?? ""]) || null,
      sent: iso(a.submitted_at || a.created_at),
      href: linkTo(id),
      stamp: [a.state, a.last_program_activity_at, a.last_reporter_activity_at, a.bounty_awarded_at, a.closed_at].join(),
    };
  }

  function messageOf(raw: NonNullable<Many<RawActivity>["data"]>[number], reporter: string): Message | null {
    const { type = "", attributes: a } = raw;
    if (a.internal) return null;
    const who = raw.relationships?.actor?.data?.attributes;
    const name = line(who?.username || who?.name, 100);
    const amount = Number(a.bounty_amount ?? 0) + Number(a.bonus_amount ?? 0);
    const deed = PAID.includes(type) ? (amount ? `Paid ${money(amount, "USD")}.` : "Paid a bounty.") : (DEEDS[type] ?? "");
    const text = [deed, a.message?.trim()].filter(Boolean).join("\n\n");
    if (!text) return null;
    const ours = !!name && name.toLowerCase() === reporter.toLowerCase();
    return { key: String(raw.id), at: iso(a.created_at), changed: iso(a.updated_at || a.created_at), from: name || "HackerOne", ours, personal: !!a.message?.trim() && !a.automated_response, text };
  }

  async function scope({ id }: Programme): Promise<Scope> {
    const { found, more } = await all<RawScope>(at(id, "/structured_scopes"));
    const assets = found.map(({ id, attributes: s }) => ({
      asset: {
        id: String(id),
        name: line(s.asset_identifier, 500),
        kind: line(s.asset_type, 60).toLowerCase().replaceAll("_", " "),
        note: (s.instruction ?? "").trim(),
        pays: s.eligible_for_bounty === false ? "No bounty" : s.max_severity && s.max_severity !== "critical" ? `Severity up to ${s.max_severity}` : "",
      } satisfies Asset,
      inside: s.eligible_for_submission !== false,
    }));
    const on = (inside: boolean) => assets.filter((x) => x.inside === inside).map((x) => x.asset);
    return { inside: on(true), outside: on(false), more };
  }

  return {
    id: "hackerone",
    tellsAll: true,

    async list(page) {
      const { data = [], links } = await request<{ data?: RawReport[]; links?: { next?: string } }>(`/hackers/me/reports?page[number]=${page}&page[size]=${PAGE}`);
      return { reports: data.map(listed), more: !!links?.next };
    },

    async get(id): Promise<Details | null> {
      const found = await orNull(request<{ data: RawReport }>(`/hackers/reports/${encodeURIComponent(id)}`));
      if (!found) return null;
      const { attributes: a, relationships: r = {} } = found.data;
      const reporter = r.reporter?.data?.attributes.username || String(flawtrail.settings.hackeroneUser ?? "");
      const asset = line(r.structured_scope?.data?.attributes.asset_identifier, 2000);
      const cwe = r.weakness?.data?.attributes.external_id ?? "";
      return {
        ...listed(found.data),
        messages: (r.activities?.data ?? []).flatMap((x) => messageOf(x, reporter) ?? []).sort((x, y) => x.at.localeCompare(y.at) || Number(x.key) - Number(y.key)),
        paid: (r.bounties?.data ?? []).map(({ attributes: b }): Payment => ({
          amount: Number(b.awarded_amount ?? b.amount ?? 0) + Number(b.awarded_bonus_amount ?? b.bonus_amount ?? 0),
          currency: b.awarded_currency || "USD",
          at: iso(b.created_at || a.bounty_awarded_at),
        })),
        closed: iso(a.closed_at),
        draft: false,
        text: { description: a.vulnerability_information ?? "", impact: a.impact ?? "", severity: RATINGS[r.severity?.data?.attributes.rating ?? ""]?.severity ?? null, cwe: /^cwe-\d{1,6}$/i.test(cwe) ? cwe : "", cvss: r.severity?.data?.attributes.cvss_vector_string ?? "", affected: asset ? [asset] : [] },
      };
    },

    async programme(name): Promise<Programme | null> {
      const handle = lastPart(name).toLowerCase();
      const found = handle && (await readProgram(handle));
      if (!found) return null;
      const { attributes: a } = found;
      return { platform: "hackerone", id: a.handle.toLowerCase(), name: line(a.name || a.handle, 100), href: `https://hackerone.com/${encodeURIComponent(a.handle)}` };
    },

    scope,

    async rules(programme) {
      const [program, assets] = await Promise.all([readProgram(programme.id), scope(programme)]);
      return { ...assets, state: line(program?.attributes.submission_state, 40), text: program?.attributes.policy ?? "", exceptions: [], news: [] };
    },

    async weaknesses({ id }) {
      const { found } = await all<{ name: string; external_id?: string | null }>(at(id, "/weaknesses"));
      return found.map(({ id, attributes: w }) => ({ id: String(id), name: line(w.name, 200), cwe: (w.external_id ?? "").toLowerCase() }));
    },

    async handIn({ programme, title, text, impact, severity, weakness, asset }) {
      const attributes = {
        team_handle: programme.id,
        title,
        vulnerability_information: text,
        impact,
        severity_rating: severity === "info" ? "none" : SEVERITIES[severity].toLowerCase(),
        ...(weakness && { weakness_id: Number(weakness.id) }),
        ...(asset && { structured_scope_id: Number(asset.id) }),
      };
      const { data } = await request<{ data: { id: string } }>("/hackers/reports", { method: "POST", body: { data: { type: "report", attributes } } });
      return { id: String(data.id), href: linkTo(String(data.id)) };
    },
  };
}

const iso = (at: string | null | undefined): string => (at && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : "");
