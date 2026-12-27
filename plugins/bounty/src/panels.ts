import type { Flawtrail, PluginDefinition } from "@flawtrail/plugin-kit";
import { platformOf } from "./collect.ts";
import { programmeOf, readKept, readRow, type Unfiled, waysOf } from "./kept.ts";
import { placed, placeOf, PLATFORMS } from "./platform.ts";
import { choiceOf, counts, nameOfReport } from "./tools.ts";
import { checked, standing } from "./turn.ts";
import { date, quote, SEVERITIES, sum } from "./words.ts";

// Beside a finding: where its report stands. Beside an engagement: its programme.

type Fact = { label: string; value: string; href?: string; tone?: "neutral" | "info" | "success" | "warning" | "danger" };
const fact = (label: string, value: string, more: Pick<Fact, "href" | "tone"> = {}): Fact => ({ label, value: value.slice(0, 500), ...more });

async function report({ findingId }: { findingId: string | null }, flawtrail: Flawtrail) {
  const row = await readRow(flawtrail, findingId!);
  if (!row) return null;
  const choice = choiceOf(flawtrail);
  const { programme, form, finding, begun } = row;
  const check = checked(row, choice);
  const { word, line, lineTone } = standing(row, choice);
  const last = row.checks[0];
  const lastCheck = last ? [fact("Last check", `${last.works ? "Still works" : "Gone"}, ${date(last.at, choice.now)}, by ${last.by}`, { tone: check.tone })] : [];
  if (!row.report) {
    return {
      blocks: [
        { type: "facts" as const, items: [fact("Programme", placed(programme), { href: programme.href || undefined }), fact("Stands at", line === "Your turn" ? `${word}, not handed in yet` : `${word}, not handed in`), ...(begun ? [fact(`On ${PLATFORMS[begun.platform]}`, "Only a draft", { href: begun.href })] : []), ...lastCheck] },
        ...(form?.missing.length ? [{ type: "list" as const, title: "Still missing", items: form.missing.map((text) => ({ text: text.slice(0, 300) })) }] : []),
      ],
      actions: ["handIn", "check", "record"],
    };
  }
  const { rating, paid, handedIn, href, theirs } = row.report;
  const followed = programme.platform === "hackerone" && !!(await platformOf(flawtrail, "hackerone"));
  return {
    blocks: [
      {
        type: "facts" as const,
        items: [
          fact("Report", nameOfReport(row.report), { href: href || undefined }),
          fact("Stands at", `${word}, ${line === "Closed" || line === "Fix not checked" ? line.toLowerCase() : line.replace(/^(Your|Their|The)/, (w) => w.toLowerCase())}`.replace(/^(Closed|Resolved), closed$/, "$1"), { tone: lineTone }),
          ...(rating ? [fact("They say", rating.severity === finding.severity ? rating.word : `${rating.word}. You rated it ${SEVERITIES[finding.severity]}`)] : []),
          ...(handedIn.at ? [fact("Handed in", `${date(handedIn.at, choice.now)}${handedIn.by ? `, by ${handedIn.by}` : ""}`)] : []),
          ...lastCheck,
          fact("Paid", sum(paid) || "Nothing yet"),
        ],
      },
      ...(theirs && !row.asked.some((a) => a.tool === "reply") ? [{ type: "text" as const, text: `${theirs.from} wrote on ${date(theirs.at, choice.now)}: ${quote(theirs.text, 500)}` }] : []),
    ],
    actions: ["answer", "check", ...(followed ? [] : ["update"])],
  };
}

async function programme({ engagementId }: { engagementId: string | null }, flawtrail: Flawtrail) {
  const engagement = engagementId!;
  const known = await programmeOf(flawtrail, engagement);
  if (!known) {
    // Other engagements have the button in their menu, for whoever needs it there.
    if ((await flawtrail.engagements.get(engagement)).type !== "bug_bounty") return null;
    return { blocks: [{ type: "text" as const, text: "Say which programme this engagement is for. Its findings can then be handed in there, and its reports are followed." }], actions: ["connect"] };
  }
  const [kept, unfiled, { auto, accept }] = await Promise.all([readKept(flawtrail, { engagement }), flawtrail.storage.get<Unfiled>("unfiled", { engagement }), waysOf(flawtrail, engagement)]);
  const { open, accepted, paidEver } = counts(kept, new Date().toISOString());
  const left = unfiled?.reports.length ?? 0;
  return {
    blocks: [
      { type: "facts" as const, items: [fact("Programme", placed(known), { href: known.href || undefined }), fact("Reports", `${kept.rows.filter((r) => r.report).length} handed in, ${open} open, ${accepted} accepted`), fact("Paid", paidEver || "Nothing yet"), ...(known.platform === "other" ? [] : [fact("New reports", auto ? "Come in automatically" : "Wait until you bring them in"), fact("Triage", accept ? "Skipped for what is handed in" : "You accept each report")])] },
      ...(left ? [{ type: "note" as const, text: `${left === 1 ? "One report" : `${left} reports`} on ${placeOf(known)} ${left === 1 ? "has" : "have"} no finding here yet.` }] : []),
    ],
    actions: [...(left ? ["bring"] : []), "settings"],
  };
}

export const panels: PluginDefinition["panels"] = { report, programme };
