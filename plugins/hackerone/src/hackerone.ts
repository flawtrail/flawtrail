import type { Flawtrail } from "@flawtrail/plugin-kit";
import { ASK, client, lastPart, orNull } from "../../shared/src/api.ts";
import { readable, type Platform, type Report } from "../../shared/src/bounty.ts";
import { line } from "../../shared/src/text.ts";

// HackerOne's API for organisations.
//
// https://api.hackerone.com/customer-resources/
// https://api.hackerone.com/customer-reference/

interface One<T> {
  data?: { id: string; attributes: T } | null;
}
interface RawReport {
  id: string;
  attributes: { title?: string; state: string; created_at: string; vulnerability_information?: string };
  relationships?: {
    program?: One<{ handle: string }>;
    reporter?: One<{ username: string }>;
    severity?: One<{ rating?: string; cvss_vector_string?: string }>;
    weakness?: One<{ external_id?: string }>;
    structured_scope?: One<{ asset_identifier?: string }>;
    bounties?: { data?: { attributes: { amount?: string | null; bonus_amount?: string | null } }[] };
  };
}
interface Pages<T> {
  data: T[];
  links?: { next?: string };
}

/** What each state is called on HackerOne, and whether the report is still open in it. */
const STATES: Record<string, { word: string; tone: Report["tone"]; open: boolean }> = {
  new: { word: "New", tone: "info", open: true },
  "pending-program-review": { word: "Pending program review", tone: "info", open: true },
  "needs-more-info": { word: "Needs more info", tone: "warning", open: true },
  triaged: { word: "Triaged", tone: "info", open: true },
  retesting: { word: "Retesting", tone: "info", open: true },
  resolved: { word: "Resolved", tone: "success", open: false },
  informative: { word: "Informative", tone: "neutral", open: false },
  duplicate: { word: "Duplicate", tone: "neutral", open: false },
  "not-applicable": { word: "N/A", tone: "neutral", open: false },
  spam: { word: "Spam", tone: "neutral", open: false },
};
const ACCEPTED = ["triaged", "retesting"];
const SEVERITY = { critical: "critical", high: "high", medium: "medium", low: "low", none: "info" } as const;
/** Whole reports come along, and an answer can be 5 MB. */
const PAGE = 25;
export const THANKS = "This is fixed. Thank you for your report.";

export function connect(flawtrail: Flawtrail): Platform {
  const setting = (key: string) => String(flawtrail.settings[key] ?? "").trim();
  const program = lastPart(setting("program")).toLowerCase();
  const states = setting("which") === "open" ? Object.keys(STATES).filter((s) => STATES[s]!.open) : ACCEPTED;
  const request = client(flawtrail, "HackerOne", "https://api.hackerone.com/v1", { headers: { accept: "application/json" }, auth: { basic: [setting("identifier"), "token"] } });
  const at = (id: string, rest = "") => `/reports/${encodeURIComponent(id)}${rest}`;

  function read({ id, attributes: a, relationships: r = {} }: RawReport, ours: boolean): Report {
    const { word = line(a.state, 60), tone = "neutral", open = false } = STATES[a.state] ?? {};
    const severity = r.severity?.data?.attributes;
    const cwe = r.weakness?.data?.attributes.external_id ?? "";
    const asset = line(r.structured_scope?.data?.attributes.asset_identifier, 2000);
    const paid = (r.bounties?.data ?? []).reduce((sum, { attributes: b }) => sum + Number(b.amount ?? 0) + Number(b.bonus_amount ?? 0), 0);
    return {
      id: String(id),
      state: word,
      tone,
      open,
      wanted: ours && states.includes(a.state),
      reporter: line(r.reporter?.data?.attributes.username, 100),
      paid: paid > 0 ? `${paid.toFixed(2).replace(/\.00$/, "")} USD` : "",
      sent: new Date(a.created_at).toISOString(),
      issue: {
        title: line(a.title, 300) || `HackerOne report ${id}`,
        // Nobody rated it yet: people decide when they sort it.
        severity: SEVERITY[severity?.rating as keyof typeof SEVERITY] ?? "medium",
        cvss: severity?.cvss_vector_string?.slice(0, 200),
        cwe: /^cwe-\d{1,6}$/i.test(cwe) ? cwe : undefined,
        affected: asset ? [asset] : [],
        description: readable(a.vulnerability_information ?? ""),
      },
    };
  }

  return {
    name: "HackerOne",
    word: "report",
    scope: `${program} ${states.join()}`,
    link: (id) => ({ name: `#${id}`, href: `https://hackerone.com/reports/${id}` }),

    async list({ changed, sent, page }) {
      const query = new URLSearchParams([
        ["filter[program][]", program],
        ...states.map((s) => ["filter[state][]", s]),
        ...(changed ? [["filter[last_activity_at__gt]", changed]] : []),
        ...(sent ? [["filter[created_at__gt]", sent]] : []),
        ["sort", "reports.created_at"],
        ["page[number]", String(page)],
        ["page[size]", String(PAGE)],
      ]);
      const { data, links } = await request<Pages<RawReport>>(`/reports?${query}`);
      return { reports: data.map((r) => read(r, true)), more: !!links?.next };
    },

    async get(id) {
      const found = await orNull(request<{ data: RawReport }>(at(id)));
      // The token may see other programmes too.
      return found && read(found.data, found.data.relationships?.program?.data?.attributes.handle.toLowerCase() === program);
    },

    async check() {
      const handles: string[] = [];
      for (let page = 1, more = true; more && page <= 10; page++) {
        const { data, links } = await request<Pages<{ attributes: { handle: string } }>>(`/me/programs?page[number]=${page}&page[size]=100`);
        handles.push(...data.map((p) => p.attributes.handle.toLowerCase()));
        more = !!links?.next;
      }
      if (handles.includes(program)) return;
      const others = handles.length ? `It can see: ${handles.slice(0, 5).join(", ")}${handles.length > 5 ? " and others" : ""}.` : "It can't see any. Give it access in HackerOne, under Organization Settings → API Tokens.";
      throw new Error(line(`The token can't see a programme called ${program}. ${others} ${ASK}`, 300));
    },

    // Without "internal" the reporter would get it.
    comment: async (id, message) => void (await request(at(id, "/activities"), { method: "POST", body: { data: { type: "activity-comment", attributes: { message, internal: true } } } })),
    resolve: async (id) => void (await request(at(id, "/state_changes"), { method: "POST", body: { data: { type: "state-change", attributes: { message: THANKS, state: "resolved" } } } })),
    notes: {
      comment: "It is an internal comment: only your team on HackerOne can read it.",
      resolve: `The reporter gets the message “${THANKS}” and reputation. You can't undo this from Flawtrail.`,
    },
  };
}
