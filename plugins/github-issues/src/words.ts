import type { FindingDetail } from "@flawtrail/plugin-kit";
import { line } from "../../shared/src/text.ts";

// What an issue says. Everything a person wrote has to stay words: GitHub
// writes to whoever "@name" is, and "#12" shows up in the history of issue 12.

export const SEVERITY = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Info" };
const MOST_TARGETS = 20;
/** GitHub takes 65,536 characters. */
const LONGEST = 60_000;
/** Shown as nothing, and keeps a sign from meaning something. */
const NOTHING = "&#8203;";

/** Code, links and bare addresses stay as they are: there the signs mean nothing. */
const SIGNS = /\\[\\`*_[\]<>]|(?<ticks>`+)(?!`)[\s\S]*?[^`]\k<ticks>(?!`)|\]\([^)\s]*\)|https?:\/\/[^\s)<]+|(?<entity>&)(?=#?\w+;)|(?<sign>(?<!\w)@(?=\w)|#(?=\d)|\bGH-(?=\d))/gi;
export const quiet = (markdown: string) =>
  markdown.replace(SIGNS, (all, ...rest) => {
    const { entity, sign } = rest.at(-1) as Record<string, string | undefined>;
    return entity ? "&amp;" : sign ? all + NOTHING : all;
  });

/** One line of plain text. */
const plain = (value: string) => quiet(line(value, 200).replace(/[\\`*_[\]<>~|]/g, "\\$&"));
/** One line in the letters of code. */
function code(value: string): string {
  const text = line(value, 500) || "-";
  const ticks = "`".repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((t) => t.length)) + 1);
  const space = /^`|`$/.test(text) ? " " : "";
  return ticks + space + text + space + ticks;
}

/** As much as fits, up to the end of a paragraph and with its code block closed. */
export function fit(markdown: string, longest = LONGEST): string {
  if (markdown.length <= longest) return markdown;
  const start = markdown.slice(0, longest);
  const text = start.slice(0, Math.max(start.lastIndexOf("\n\n"), 0) || longest).toWellFormed();
  // Its spaces too: a block in a list ends where it started.
  let fence = "";
  for (const row of text.split("\n")) {
    const [ticks] = /^\s*(?:`{3,}|~{3,})/.exec(row) ?? [];
    if (!fence) fence = ticks ?? "";
    else if (ticks && row.trimEnd() === ticks && ticks.trim().startsWith(fence.trim())) fence = "";
  }
  return `${text}${fence && `\n${fence}`}\n\nThe rest didn't fit. It is in Flawtrail.`;
}

const nameOf = (f: { ref: string | null }) => f.ref ?? "the finding";
export const linkTo = (f: { ref: string | null; url: string }) => `[${f.ref ?? "The finding"} in Flawtrail](${f.url})`;

/** Ends every issue, and isn't shown. With it an issue is found again when GitHub's answer got lost. */
export const markOf = (f: { id: string }) => `<!-- flawtrail:${f.id} -->`;

export interface Text {
  title: string;
  body: string;
}

/** For a repository that everybody can read. */
export const bare = (f: FindingDetail): Text => ({ title: `Security finding ${f.ref ?? ""}`.trim(), body: `Read about it in Flawtrail: ${linkTo(f)}\n\n${markOf(f)}` });

export function full(f: FindingDetail, writeUp: boolean): Text {
  const facts: [string, string | null | undefined | false][] = [
    ["Severity", SEVERITY[f.severity]],
    ["CVSS", f.cvss && `${f.cvss.score} (${code(f.cvss.vector)})`],
    ["System", f.system && plain(f.system.name)],
    ["Fix before", f.dueAt?.slice(0, 10)],
  ];
  const more = f.affected.length - MOST_TARGETS;
  const part = (title: string, text: string) => (text.trim() ? [`## ${title}\n\n${quiet(text.trim())}`] : []);
  const references = f.references.filter((r) => /^https?:\/\/[^\s<>]+$/i.test(r));
  const body = [
    `[Open ${nameOf(f)} in Flawtrail](${f.url})`,
    facts.flatMap(([label, value]) => (value ? [`- **${label}:** ${value}`] : [])).join("\n"),
    ...(f.affected.length ? [`### Affected\n\n${f.affected.slice(0, MOST_TARGETS).map((a) => `- ${code(a)}`).join("\n")}${more > 0 ? `\n- And ${more} more in Flawtrail.` : ""}`] : []),
    ...(writeUp
      ? [...part("Description", f.description), ...part("Impact", f.impact), ...part("Steps to reproduce", f.steps), ...part("Recommendation", f.recommendation), ...(references.length ? [`## References\n\n${references.map((r) => `- <${r}>`).join("\n")}`] : [])]
      : ["The full write-up is in Flawtrail."]),
  ].join("\n\n");
  return { title: line(`[${SEVERITY[f.severity]}] ${f.ref ?? ""}: ${f.title}`, 250), body: `${fit(body)}\n\n${markOf(f)}` };
}
