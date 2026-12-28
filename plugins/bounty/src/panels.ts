import type { Flawtrail, PluginDefinition } from "@flawtrail/plugin-kit";
import { platformOf } from "./collect.ts";
import { byHandOf, programmeOf, readKept, readRow, type Report, type Scoped, type Unfiled, waysOf } from "./kept.ts";
import { isUntold, nameOfReport, placed, placeOf, PLATFORMS } from "./platform.ts";
import { readRules, type Rules } from "./rules.ts";
import { scopeWords } from "./scope.ts";
import { choiceOf, counts } from "./tools.ts";
import { checked, scopeNews, scopePage, setBy, standing } from "./turn.ts";
import { ago, date, quote, sentences, SEVERITIES, sum } from "./words.ts";

// Beside a finding: where its report stands. Beside an engagement: its programme.

type Fact = { label: string; value: string; href?: string; tone?: "neutral" | "info" | "success" | "warning" | "danger" };
const fact = (label: string, value: string, more: Pick<Fact, "href" | "tone"> = {}): Fact => ({ label, value: value.slice(0, 500), ...more });

/** Who gave it the status it has here, why, and what the platform says. */
function byHand(report: Report, now: string): Fact[] {
  const set = byHandOf(report);
  if (!set) return [];
  return [fact("Set by hand", sentences(set.by && `By ${set.by}, ${date(set.at, now)}`, set.over && `${PLATFORMS[report.platform]} still says ${set.over}`, set.why))];
}

async function report({ findingId }: { findingId: string | null }, flawtrail: Flawtrail) {
  const row = await readRow(flawtrail, findingId!);
  if (!row) return null;
  const choice = choiceOf(flawtrail);
  const { programme, form, finding, begun } = row;
  const check = checked(row, choice);
  const { word, line, lineTone } = standing(row, choice);
  const last = row.checks[0];
  const lastCheck = last ? [fact("Last check", `${last.works ? "Still works" : "No longer works"}, ${date(last.at, choice.now)}, by ${last.by}`, { tone: check.tone })] : [];
  if (!row.report) {
    return {
      blocks: [
        { type: "facts" as const, items: [fact("Programme", placed(programme), { href: programme.href || undefined }), fact("Status", line === "Waiting for you" ? `${word}, not submitted yet` : `${word}, not submitted`), ...(begun ? [fact(`On ${PLATFORMS[begun.platform]}`, "Only a draft", { href: begun.href })] : []), ...lastCheck] },
        ...(form?.missing.length ? [{ type: "list" as const, title: "Still missing", items: form.missing.map((text) => ({ text: text.slice(0, 300) })) }] : []),
      ],
      actions: ["handIn", "check", "record"],
    };
  }
  const { rating, paid, handedIn, href, theirs } = row.report;
  const platform = await platformOf(flawtrail, programme.platform);
  const untold = !!theirs && isUntold(theirs.text);
  const stands = line === "Closed" || line === "Fix not checked" ? line.toLowerCase() : line.replace(/^(Waiting|The)/, (w) => w.toLowerCase());
  return {
    blocks: [
      {
        type: "facts" as const,
        items: [
          fact("Report", nameOfReport(row.report), { href: href || undefined }),
          fact("Status", line === setBy(row.report) ? word : `${word}, ${stands}`.replace(/^(Closed|Resolved), closed$/, "$1"), { tone: lineTone }),
          ...byHand(row.report, choice.now),
          ...(rating ? [fact("Their rating", rating.severity === finding.severity ? rating.word : `${rating.word}. You rated it ${SEVERITIES[finding.severity]}`)] : []),
          ...(handedIn.at ? [fact("Submitted", `${date(handedIn.at, choice.now)}${handedIn.by ? `, by ${handedIn.by}` : ""}`)] : []),
          ...lastCheck,
          fact("Paid", sum(paid) || "Nothing yet"),
        ],
      },
      ...(theirs && !row.asked.some((a) => a.tool === "reply") ? [{ type: "text" as const, text: `${theirs.from} wrote on ${date(theirs.at, choice.now)}${untold ? `. ${placeOf(programme)} doesn’t give the text to other programs.` : `: ${quote(theirs.text, 500)}`}` }] : []),
    ],
    actions: ["answer", "check", ...(untold ? ["paste"] : []), ...(platform?.tellsAll ? [] : ["update"])],
  };
}

/** How somebody may test there. The list is what never to do. */
function rulesBlocks(rules: Rules | null, now: string) {
  if (!rules) return [{ type: "note" as const, tone: "warning" as const, text: "The rules for testing aren’t filled in yet. Agents ask for them before they test." }];
  const { headers, rate, scanning, accounts, never, link, by, at } = rules;
  const facts = [
    ...headers.map((h, i) => fact(i ? "" : headers.length === 1 ? "Header to send" : "Headers to send", h)),
    ...(rate ? [fact("Highest request rate", rate)] : []),
    ...(scanning ? [fact("Automated scanning", scanning, { tone: scanning === "Allowed" ? "neutral" : "warning" })] : []),
    ...(accounts ? [fact("Accounts to use", accounts)] : []),
    ...(link ? [fact("Rules", URL.parse(link)?.hostname ?? link, { href: link })] : []),
    fact("Filled in", `${date(at, now)}, by ${by}`),
  ];
  return [{ type: "facts" as const, items: facts }, ...(never.length ? [{ type: "list" as const, title: "Never do this", items: never.map((text) => ({ text })) }] : [])];
}

async function programme({ engagementId }: { engagementId: string | null }, flawtrail: Flawtrail) {
  const engagement = engagementId!;
  const known = await programmeOf(flawtrail, engagement);
  if (!known) {
    // Other engagements have the button in their menu, for whoever needs it there.
    if ((await flawtrail.engagements.get(engagement)).type !== "bug_bounty") return null;
    return { blocks: [{ type: "text" as const, text: "Say which programme this engagement is for. Its findings can then be submitted there, and its reports are followed." }], actions: ["connect"] };
  }
  const [kept, unfiled, { auto, accept, scope }, rules, scoped] = await Promise.all([readKept(flawtrail, { engagement }), flawtrail.storage.get<Unfiled>("unfiled", { engagement }), waysOf(flawtrail, engagement), readRules(flawtrail, engagement, known), flawtrail.storage.get<Scoped>("scoped", { engagement })]);
  const now = new Date().toISOString();
  const { open, accepted, paidEver } = counts(kept, now);
  const left = unfiled?.reports.length ?? 0;
  const follows = scopeWords(scoped, scope, known, (at) => ago(at, now));
  return {
    blocks: [
      ...kept.scopes.map(({ news }) => ({ type: "note" as const, tone: news.out.length || news.gone.length ? ("warning" as const) : ("info" as const), text: `${known.name} changed its scope. ${scopeNews(news)}`.slice(0, 1_000) })),
      { type: "facts" as const, items: [fact("Programme", placed(known), { href: known.href || undefined }), fact("Reports", `${kept.rows.filter((r) => r.report).length} submitted, ${open} open, ${accepted} accepted`), fact("Paid", paidEver || "Nothing yet"), ...(known.platform === "other" ? [] : [fact("New reports", auto ? "Imported automatically" : "Not imported automatically"), fact("Triage", accept ? "Skipped for submitted reports" : "You accept each report"), fact("Scope", follows.value, { href: scopePage(engagement), tone: follows.warning ? "warning" : undefined })])] },
      ...(left ? [{ type: "note" as const, text: `${left === 1 ? "One report" : `${left} reports`} on ${placeOf(known)} ${left === 1 ? "has" : "have"} no finding here yet.` }] : []),
      ...rulesBlocks(rules, now),
    ],
    actions: [...(left ? ["bring"] : []), "rules", "settings"],
  };
}

export const panels: PluginDefinition["panels"] = { report, programme };
