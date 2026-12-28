import type { Flawtrail } from "@flawtrail/plugin-kit";
import { ASK, client, lastPart, orNull } from "../../shared/src/api.ts";
import { readable, type Platform, type Report } from "../../shared/src/bounty.ts";
import { line } from "../../shared/src/text.ts";

// Bugcrowd's REST API.
//
// https://docs.bugcrowd.com/api/getting-started/
// https://docs.bugcrowd.com/api/1.4.1/

type Link = { data?: { id: string } | null };
interface RawSubmission {
  id: string;
  attributes: {
    title?: string;
    description?: string | null;
    extra_info?: string | null;
    http_request?: string | null;
    bug_url?: string | null;
    remediation_advice?: string | null;
    vulnerability_references?: string | null;
    severity?: number | null;
    state: string;
    duplicate?: boolean;
    submitted_at: string;
  };
  relationships?: { program?: Link; researcher?: Link; target?: Link; cvss_vector?: Link; monetary_rewards?: { data?: { id: string }[] } };
}
/** What comes along with a submission: all kinds in one list. */
interface Included {
  id: string;
  attributes?: Record<string, unknown>;
}

/** What each state is called on Bugcrowd, and whether the submission is still open in it. */
const STATES: Record<string, { word: string; tone: Report["tone"]; open: boolean }> = {
  new: { word: "New", tone: "info", open: true },
  triaged: { word: "Triaged", tone: "info", open: true },
  unresolved: { word: "Unresolved", tone: "info", open: true },
  resolved: { word: "Resolved", tone: "success", open: false },
  informational: { word: "Informational", tone: "neutral", open: false },
  out_of_scope: { word: "Out of scope", tone: "neutral", open: false },
  not_reproducible: { word: "Not reproducible", tone: "neutral", open: false },
  not_applicable: { word: "Not applicable", tone: "neutral", open: false },
};
/** Bugcrowd found it valid, or the programme accepted it and has to fix it. */
const ACCEPTED = ["triaged", "unresolved"];
/** P1 to P5. */
const SEVERITY = ["critical", "high", "medium", "low", "info"] as const;
/** Whole submissions come along, and an answer can be 5 MB. */
const PAGE = 25;
const INCLUDE = "include=program,researcher,target,cvss_vector,monetary_rewards";

export function connect(flawtrail: Flawtrail): Platform {
  const setting = (key: string) => String(flawtrail.settings[key] ?? "").trim();
  const program = lastPart(setting("program"));
  const states = setting("which") === "open" ? Object.keys(STATES).filter((s) => STATES[s]!.open) : ACCEPTED;
  const request = client(flawtrail, "Bugcrowd", "https://api.bugcrowd.com", { headers: { accept: "application/vnd.bugcrowd+json" }, auth: { header: ["authorization", "token", `Token ${setting("username")}:`] } });
  const at = (id: string) => `/submissions/${encodeURIComponent(id)}`;

  function read({ id, attributes: a, relationships: r = {} }: RawSubmission, included: Included[] = [], ours?: true): Report {
    const about = (link: Link | undefined) => included.find((i) => i.id === link?.data?.id)?.attributes ?? {};
    const { word = line(a.state, 60), tone = "neutral", open = false } = STATES[a.state] ?? {};
    const affected = [line(a.bug_url, 2000), line(about(r.target).name, 2000)].filter(Boolean);
    return {
      id,
      state: a.duplicate ? `${word} (duplicate)` : word,
      tone,
      open,
      wanted: (ours || about(r.program).code === program) && states.includes(a.state) && !a.duplicate,
      reporter: line(about(r.researcher).name, 100),
      paid: (r.monetary_rewards?.data ?? []).map((m) => about({ data: m })).filter((m) => !m.cancelled && m.formatted_amount).map((m) => line(m.formatted_amount, 40)).join(" + "),
      sent: new Date(a.submitted_at).toISOString(),
      issue: {
        title: line(a.title, 300) || "Bugcrowd submission",
        // Nobody rated it yet: people decide when they sort it.
        severity: SEVERITY[(a.severity ?? 3) - 1] ?? "medium",
        cvss: vectorOf(about(r.cvss_vector)),
        affected: [...new Set(affected)],
        description: readable([a.description, a.extra_info].filter(Boolean).join("\n\n")),
        recommendation: readable(a.remediation_advice ?? ""),
        references: (a.vulnerability_references?.slice(0, 20_000).match(/https?:\/\/[^\s<>()[\]"'`]{1,1900}/g) ?? []).slice(0, 50),
        evidence: a.http_request ? [{ caption: "HTTP request from the submission", request: a.http_request.slice(0, 200_000) }] : [],
      },
    };
  }

  return {
    name: "Bugcrowd",
    word: "submission",
    scope: `${program} ${states.join()}`,
    // Bugcrowd's API gives no number and no address, so this has the first part of the id.
    link: (id) => ({ name: id.slice(0, 8), href: `https://tracker.bugcrowd.com/${encodeURIComponent(program)}/submissions/${id}` }),

    async list({ changed, sent, page }) {
      const query = new URLSearchParams([
        ["filter[program]", program],
        ["filter[state]", states.join()],
        ["filter[duplicate]", "false"],
        ...(changed ? [["filter[updated]", `from.${changed}`]] : []),
        ...(sent ? [["filter[submitted]", `from.${sent}`]] : []),
        ["sort", "submitted-asc"],
        ["page[limit]", String(PAGE)],
        ["page[offset]", String((page - 1) * PAGE)],
      ]);
      const { data, included, links } = await request<{ data: RawSubmission[]; included?: Included[]; links?: { next?: string } }>(`/submissions?${INCLUDE}&${query}`);
      return { reports: data.map((s) => read(s, included, true)), more: !!links?.next };
    },

    async get(id) {
      const found = await orNull(request<{ data: RawSubmission; included?: Included[] }>(`${at(id)}?${INCLUDE}`));
      return found && read(found.data, found.included);
    },

    async check() {
      const { data } = await request<{ data: { attributes: { code: string } }[] }>("/programs?fields[program]=code&page[limit]=100");
      const codes = data.map((p) => p.attributes.code);
      if (codes.includes(program) || codes.length === 100) return;
      const others = codes.length ? `It can see: ${codes.slice(0, 5).join(", ")}${codes.length > 5 ? " and others" : ""}.` : "It can't see any. The person it belongs to has to be in the programme's team.";
      throw new Error(line(`The token can't see a programme with the code ${program}. ${others} ${ASK}`, 300));
    },

    // "customer" is the programme's own team: not the researcher, and not Bugcrowd either.
    comment: async (id, body) => void (await request("/comments", { method: "POST", body: { data: { type: "comment", attributes: { body, visibility_scope: "customer" }, relationships: { submission: { data: { id, type: "submission" } } } } } })),
    resolve: async (id) => void (await request(at(id), { method: "PATCH", body: { data: { type: "submission", attributes: { state: "resolved" } } } })),
    notes: {
      comment: "Only your own team can read it. The researcher and Bugcrowd can't.",
      resolve: "The researcher can see it. It pays nobody. You can't undo this from Flawtrail.",
    },
  };
}

/** Bugcrowd gives a CVSS vector in parts. Flawtrail leaves out one that isn't right. */
function vectorOf(v: Record<string, unknown>): string | undefined {
  const shared = { AV: v.attack_vector, AC: v.attack_complexity };
  const parts =
    v.version === "4.0"
      ? { ...shared, AT: v.attack_requirements, PR: v.privileges_required, UI: v.user_interaction, VC: v.vulnerable_confidentiality, VI: v.vulnerable_integrity, VA: v.vulnerable_availability, SC: v.subsequent_confidentiality, SI: v.subsequent_integrity, SA: v.subsequent_availability }
      : { ...shared, PR: v.privileges_required, UI: v.user_interaction, S: v.authorization_scope, C: v.confidentiality_impact, I: v.integrity_impact, A: v.availability_impact };
  if (!v.version || Object.values(parts).some((x) => !x)) return undefined;
  return line(`CVSS:${v.version}/${Object.entries(parts).map(([k, x]) => `${k}:${x}`).join("/")}`, 200);
}
