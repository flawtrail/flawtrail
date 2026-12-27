import { plural } from "../../src/issues.ts";
import { findings } from "../../src/formats/findings.ts";
import { type Draft, toFormat } from "./draft.ts";
import { make } from "./dom.ts";

const MOST_ROWS = 5000;
const MOST_SHOWN = 25;
export const SEVERITY = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Informational" };

/** Texts are escaped for Markdown. Here they are shown as people wrote them. */
const text = (escaped: string | undefined) => (escaped ?? "").replace(/\\([\\`*_])/g, "$1");
const amount = (n: number) => n.toLocaleString();

export type Result = ReturnType<typeof findings>;

/** What comes out of the example, or null without one. */
export function outcome(d: Draft): Result | null {
  if (!d.example) return null;
  const { header, rows } = d.example.table;
  return findings({ header, rows: rows.length > MOST_ROWS ? rows.slice(0, MOST_ROWS) : rows }, toFormat(d, true), d.id ?? "preview", true);
}

export function summary(d: Draft, r: Result): string {
  const rows = d.example!.table.rows.length;
  const more = rows > MOST_ROWS || !d.example!.whole;
  return `${plural(r.issues.length, "finding")} from ${more ? `the first ${amount(Math.min(rows, MOST_ROWS))} rows` : plural(rows, "row")}`;
}

function finding(issue: Result["issues"][number]): HTMLElement {
  const targets = issue.affected ?? [];
  const parts: [string, string][] = [
    ["Targets", targets.slice(0, 8).join("\n") + (targets.length > 8 ? `\nand ${targets.length - 8} more` : "")],
    ["Description", text(issue.description)],
    ["Impact", text(issue.impact)],
    ["Recommendation", text(issue.recommendation)],
    ...(issue.evidence ?? []).slice(0, 3).map((e): [string, string] => ["Evidence", [e.caption !== "Evidence" && e.caption, e.text].filter(Boolean).join("\n")]),
    ["Links", (issue.references ?? []).join("\n")],
    ["CWE", issue.cwe ? `CWE-${issue.cwe}` : ""],
    ["CVSS", issue.cvss ?? ""],
  ];
  const filled = parts.filter(([, v]) => v);
  return make(
    "details",
    {},
    make("summary", {}, make("span", { className: `severity ${issue.severity}`, textContent: SEVERITY[issue.severity] }), make("span", { className: "title", textContent: issue.title }), make("small", { textContent: targets.length === 1 ? targets[0]! : targets.length ? plural(targets.length, "target") : "" })),
    filled.length
      ? make("dl", {}, ...filled.flatMap(([k, v]) => [make("dt", { textContent: k }), make("dd", { textContent: v.length > 600 ? `${v.slice(0, 600)}…` : v })]))
      : make("p", { className: "muted", textContent: "There is nothing more about it in the file." }),
  );
}

export function drawPreview(at: HTMLElement, d: Draft, r: Result | null) {
  if (!r) {
    at.replaceChildren(make("h2", { textContent: "What comes out" }), make("p", { className: "muted", textContent: "Choose an example, and you see here what is made of it." }));
    return;
  }
  // The first one is open, so people see that there is more in them. After that, what they opened stays open.
  const before = at.querySelector("details") ? [...at.querySelectorAll("details[open] .title")].map((t) => t.textContent) : r.issues.slice(0, 1).map((i) => i.title);
  const informational = r.issues.filter((i) => i.severity === "info").length;
  at.replaceChildren(
    make("h2", { textContent: "What comes out" }),
    make("p", { className: "sum" }, make("strong", { textContent: summary(d, r) })),
    ...(r.warnings ?? []).map((n) => make("p", { className: "note", textContent: n })),
    ...(informational ? [make("p", { className: "muted", textContent: `${informational === 1 ? "The informational one is" : `The ${informational} informational ones are`} only imported with “Include informational issues”.` })] : []),
    make("div", { className: "found" }, ...r.issues.slice(0, MOST_SHOWN).map(finding)),
    ...(r.issues.length > MOST_SHOWN ? [make("p", { className: "muted", textContent: `and ${amount(r.issues.length - MOST_SHOWN)} more` })] : []),
  );
  for (const e of at.querySelectorAll("details")) e.open = before.includes(e.querySelector(".title")!.textContent);
}
