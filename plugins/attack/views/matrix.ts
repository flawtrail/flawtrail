import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Cell, Column, Covered } from "../src/cover.ts";
import { ABOUT } from "../src/notice.ts";
import type { Overview } from "../src/server.ts";
import { $, busy, fail, link, make, some } from "./parts/dom.ts";

// What the findings of an engagement cover. One column for each tactic, and
// under each technique its findings.

const STEPS: [from: number, className: string, label: string][] = [[1, "n", "1"], [2, "n two", "2"], [3, "n some", "3 or 4"], [5, "n many", "5 or more"]];
const number = (n: number, textContent = String(n)) => make("span", { className: STEPS.findLast(([from]) => n >= from)![1], textContent });

const LEFT = 25;
const finding = (f: Covered) => [...(f.ref ? [make("span", { className: "ref", textContent: f.ref })] : []), link(f.title, `/findings/${encodeURIComponent(f.id)}`)];

function cell(c: Cell): HTMLLIElement {
  const count = number(c.findings.length);
  count.title = some(c.findings.length, "finding");
  return make(
    "li",
    {},
    make(
      "details",
      {},
      make("summary", {}, count, make("span", {}, make("span", { className: "id", textContent: c.id }), c.name)),
      make("div", { className: "inside" }, make("ul", {}, ...c.findings.map((f) => make("li", {}, ...finding(f)))), link("Read about it at MITRE", c.url, { className: "link outside", ariaLabel: `Read about ${c.name} at MITRE` })),
    ),
  );
}
const column = (c: Column) => make("section", { className: "tactic" }, make("h3", {}, c.name, make("span", { textContent: some(c.cells.length, "technique") })), make("ul", {}, ...c.cells.map(cell)));

function draw(o: Overview) {
  $("lead").textContent = o.techniques
    ? `${some(o.techniques, "technique")} in ${o.columns.length} of ${o.columns.length + o.uncovered.length} tactics, from ${o.covered} of ${some(o.total, "finding")}. Press one to see its findings. A technique that belongs to several tactics stands under each.`
    : o.total
      ? "No finding here has a technique yet."
      : "There are no findings yet.";
  $("legend").hidden = !o.techniques;
  $("legend").replaceChildren("Findings behind a technique:", ...STEPS.map(([from, , label]) => number(from, label)));
  $("matrix").replaceChildren(...o.columns.map(column));
  $("uncovered").hidden = !o.techniques || !o.uncovered.length;
  $("uncovered").textContent = `Nothing under ${o.uncovered.join(", ")}. That says what was found, and not that the rest is safe.`;
  $("download").hidden = !o.techniques;

  $("missing").hidden = !o.without.length;
  $("without").replaceChildren(...o.without.slice(0, LEFT).map((f) => make("li", {}, ...finding(f))));
  if (o.without.length > LEFT) $("without").append(make("li", { className: "muted", textContent: `And ${o.without.length - LEFT} more.` }));
}

$("download").addEventListener("click", () =>
  busy($<HTMLButtonElement>("download"), async () => {
    const { name, text } = await flawtrail.call<{ name: string; text: string }>("layer");
    await flawtrail.download(`${name}.json`, text);
  }),
);
$("notice").textContent = ABOUT;

await flawtrail.ready;
try {
  draw(await flawtrail.call<Overview>("overview"));
} catch (e) {
  $("lead").textContent = "";
  fail((e as Error).message);
}
document.querySelector("main")!.ariaBusy = "false";
