import type { Flawtrail } from "@flawtrail/plugin-kit";
import { client, lastPart, orNull } from "../../shared/src/api.ts";
import { line } from "../../shared/src/text.ts";
import { type Asset, type Details, type Listed, type Message, type Platform, type Programme, type Rating, type Scope, type Stand, untold } from "./platform.ts";
import { money } from "./words.ts";

// Bugcrowd's API for hackers. It only reads, and it tells that somebody wrote,
// but not what. It has no word for a duplicate either: one looks like any other
// report. Submitting and answering happen on Bugcrowd's own pages.
//
// https://docs.bugcrowd.com/hacker-api/getting-started/
// https://docs.bugcrowd.com/hacker-api/1.0.0/

interface Listing<T> {
  data: T[];
  pagination?: { has_more?: boolean };
}
interface RawListed {
  id: string;
  engagement_id: string | null;
  title: string;
  state: string;
  severity: string | null;
  needs_action: boolean;
  last_activity_at: string | null;
}
interface RawSubmission {
  data: { id: string; attributes: { draft?: boolean; engagement_id: string; title: string; state: string; submitted_at?: string | null; created_at?: string; last_activity_at?: string | null; needs_your_action?: boolean } };
  included?: { id: string; type: string; attributes: { key: string; created_at: string; actor_type: string } }[];
}
interface RawEngagement {
  id: string;
  attributes: { code: string; name?: string | null; state?: string; tagline?: string | null };
}
type Cents = Record<string, { min_cents?: number | null; max_cents?: number | null } | null>;
interface RawScope {
  in_scope?: { id: string; type?: string; value?: string | null; description?: string | null; target_group_name?: string | null; target_group_description?: string | null; reward_range?: Cents | null }[];
  out_of_scope?: { type?: string; value?: string | null; reason?: string | null }[];
  vrt_exclusions?: { vrt_ids?: { id: string }[]; exclusion_type?: string; notes?: string | null }[];
}
interface RawBrief {
  description?: string | null;
  targets_overview?: string | null;
  additional_information?: string | null;
}

const STATES: Record<string, { word: string; stand: Stand }> = {
  new: { word: "New", stand: "new" },
  triaged: { word: "Triaged", stand: "accepted" },
  unresolved: { word: "Accepted", stand: "accepted" },
  resolved: { word: "Resolved", stand: "resolved" },
  informational: { word: "Informational", stand: "closed" },
  not_applicable: { word: "Not applicable", stand: "closed" },
  not_reproducible: { word: "Not reproducible", stand: "closed" },
  out_of_scope: { word: "Out of scope", stand: "closed" },
};
const RATINGS: Rating[] = [
  { severity: "critical", word: "P1" },
  { severity: "high", word: "P2" },
  { severity: "medium", word: "P3" },
  { severity: "low", word: "P4" },
  { severity: "info", word: "P5" },
];
/** Bugcrowd never says who somebody is, only for whom they work. */
const FROM: Record<string, string> = { customer: "The programme", bugcrowd: "Bugcrowd", self: "You", researcher: "Another researcher" };
const PAGE = 100;

const linkTo = (id: string) => `https://bugcrowd.com/submissions/${encodeURIComponent(id)}`;

export function bugcrowd(flawtrail: Flawtrail): Platform {
  const request = client(flawtrail, "Bugcrowd", "https://hacker-api.bugcrowd.com/v1", { headers: { accept: "application/json" }, auth: { header: ["authorization", "bugcrowdToken", "Token "] } });
  const programmeOf = ({ id, attributes: a }: RawEngagement): Programme => ({ platform: "bugcrowd", id, name: line(a.name || a.code, 100), href: `https://bugcrowd.com/engagements/${encodeURIComponent(a.code)}` });

  /** One question for each run is enough: a list of reports only has their ids. */
  let known: Promise<Programme[]> | undefined;
  const programmes = () => (known ??= request<Listing<RawEngagement>>("/engagements").then(({ data }) => data.map(programmeOf)));
  const nameOf = async (id: string) => (await programmes()).find((p) => p.id === id)?.name ?? "";

  /** The same for one that is looked at twice in a run. */
  const read = new Map<string, Promise<RawSubmission | null>>();
  const submission = (id: string) => {
    const found = read.get(id) ?? orNull(request<RawSubmission>(`/submissions/${encodeURIComponent(id)}?include=activities`));
    read.set(id, found);
    return found;
  };

  const one = (id: string, rest = "") => `/engagements/${encodeURIComponent(id)}${rest}`;
  const stateOf = (state: string, needed: boolean) => {
    const { word = line(state, 40), stand = "new" as Stand } = STATES[state] ?? {};
    return needed ? { word: "Asked for more", stand: "asked" as const } : { word, stand };
  };

  const readScope = (id: string) => request<RawScope>(one(id, "/scope"));
  const assetsOf = (raw: RawScope | null): Scope => {
    const asset = (x: { id?: string; type?: string; value?: string | null }, note: (string | null | undefined)[], pays = ""): Asset => ({ id: x.id ?? "", name: line(x.value, 500), kind: line(x.type, 60).replaceAll("_", " "), note: note.filter(Boolean).join("\n").trim(), pays });
    return {
      inside: (raw?.in_scope ?? []).map((x) => asset(x, [x.description, x.target_group_description], rewards(x.reward_range))),
      outside: (raw?.out_of_scope ?? []).map((x) => asset(x, [x.reason])),
      more: false,
    };
  };

  return {
    id: "bugcrowd",
    listsDrafts: true,

    async list(page) {
      const { data, pagination } = await request<Listing<RawListed>>(`/submissions?limit=${PAGE}&offset=${(page - 1) * PAGE}`);
      const reports = await Promise.all(
        data.map(async (s): Promise<Listed> => ({
          id: s.id,
          programme: { id: s.engagement_id ?? "", name: s.engagement_id ? await nameOf(s.engagement_id) : "" },
          title: line(s.title, 300) || "Bugcrowd submission",
          ...stateOf(s.state, s.needs_action),
          rating: ratingOf(s.severity),
          sent: "",
          href: linkTo(s.id),
          stamp: [s.state, s.severity, s.needs_action, s.last_activity_at].join(),
        })),
      );
      return { reports, more: !!pagination?.has_more };
    },

    async get(id): Promise<Details | null> {
      const found = await submission(id);
      if (!found) return null;
      const { attributes: a } = found.data;
      const activities = (found.included ?? []).filter((x) => x.type === "submission_activity").sort((x, y) => x.attributes.created_at.localeCompare(y.attributes.created_at));
      return {
        id: found.data.id,
        programme: { id: a.engagement_id, name: await nameOf(a.engagement_id) },
        title: line(a.title, 300) || "Bugcrowd submission",
        ...stateOf(a.state, !!a.needs_your_action),
        // One without a priority comes as P3 here. The list knows better.
        rating: null,
        sent: iso(a.submitted_at || a.created_at),
        href: linkTo(found.data.id),
        stamp: "",
        messages: activities.flatMap((x) => messageOf(x, linkTo(found.data.id)) ?? []),
        paid: [],
        // It only says when something last happened.
        closed: iso(a.last_activity_at),
        draft: a.draft ?? !a.submitted_at,
        text: { description: "", impact: "", severity: null, cwe: "", cvss: "", affected: [] },
      };
    },

    async programme(name) {
      const wanted = lastPart(name).toLowerCase();
      if (!wanted) return null;
      const { data } = await request<Listing<RawEngagement>>("/engagements");
      const found = data.find((e) => [e.id, e.attributes.code, e.attributes.name ?? ""].some((x) => x.toLowerCase() === wanted));
      return found ? programmeOf(found) : null;
    },

    scope: async ({ id }) => assetsOf(await readScope(id)),

    async rules({ id }) {
      const [engagement, scope, brief, news] = await Promise.all([
        orNull(request<{ data: RawEngagement }>(one(id))),
        orNull(readScope(id)),
        orNull(request<RawBrief>(one(id, "/brief"))),
        orNull(request<Listing<{ attributes: { title?: string; body?: string; published_at?: string } }>>(one(id, "/announcements?limit=5"))),
      ]);
      return {
        ...assetsOf(scope),
        state: line(engagement?.data.attributes.state, 40).replaceAll("_", " "),
        text: [brief?.description, brief?.targets_overview, brief?.additional_information].filter(Boolean).join("\n\n"),
        exceptions: (scope?.vrt_exclusions ?? []).map((x) => `${x.exclusion_type === "out_of_scope" ? "Out of scope" : "Only under conditions"}: ${(x.vrt_ids ?? []).map((v) => v.id).join(", ")}${x.notes ? `. ${x.notes}` : ""}`),
        news: (news?.data ?? []).map(({ attributes: n }) => ({ title: line(n.title, 200), at: iso(n.published_at), text: n.body ?? "" })),
      };
    },

    // Bugcrowd's own list of kinds is only in its form.
    weaknesses: async () => [],
  };
}

const iso = (at: string | null | undefined): string => (at && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : "");
/** "p2_high" and "p2_severe" are the same one. */
const ratingOf = (severity: string | null | undefined): Rating | null => RATINGS[Number(/^p([1-5])/.exec(severity ?? "")?.[1]) - 1] ?? null;

/** "P1 $5,000 to $10,000, P2 …" */
function rewards(range: Cents | null | undefined): string {
  const said = Object.entries(range ?? {}).flatMap(([priority, r]) => (/^p[1-5]$/.test(priority) && r?.max_cents ? [`${priority.toUpperCase()} ${r.min_cents && r.min_cents !== r.max_cents ? `${money(r.min_cents / 100, "USD")} to ` : ""}${money(r.max_cents / 100, "USD")}`] : []));
  return said.join(", ");
}

/** Only what somebody wrote: where it stands comes along anyway. */
function messageOf({ id, attributes: a }: NonNullable<RawSubmission["included"]>[number], href: string): Message | null {
  if (!/comment|message|blocker/.test(a.key) || /delet|remov|resolv/.test(a.key)) return null;
  const ours = a.actor_type === "self";
  const from = FROM[a.actor_type] ?? "Bugcrowd";
  return { key: String(id), at: iso(a.created_at), changed: iso(a.created_at), from, ours, personal: true, text: ours ? "" : untold(href) };
}
