import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Overview, Row } from "../src/reports.ts";
import type { Turn } from "../src/turn.ts";
import { button, day, failed, link, make, pick, rating, severityName, standing, time } from "./dom.ts";

// What waits for somebody, and every report with where it stands.

type Which = "open" | "closed" | "all";
let which: Which = "open";
let words = "";

const open = (box: string) => flawtrail.go(box);
const section = (title: string, ...rest: (Node | false)[]) => make("section", {}, make("div", { className: "head" }, make("h2", { textContent: title }), ...rest));

function since(at: string): string {
  const minutes = Math.round((Date.now() - Date.parse(at)) / 60_000);
  if (minutes < 1) return "Fetched just now";
  if (minutes < 90) return `Fetched ${minutes === 1 ? "a minute" : `${minutes} minutes`} ago`;
  return `Fetched ${time(at)}`;
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Flawtrail fetches in the background, so this looks now and then whether it is through. */
function fetching(seen: Overview, stale: () => boolean): HTMLElement {
  const said = make("span", { textContent: seen.fetched!.at ? since(seen.fetched!.at) : "Not fetched yet" });
  said.role = "status";
  const b = button("Fetch now", async () => {
    b.disabled = true;
    said.textContent = "Fetching…";
    try {
      const { started } = await flawtrail.call<{ started: boolean }>("fetchNow");
      if (!started) said.textContent = "Fetched a moment ago. Fetching again within a minute…";
      const before = Date.now();
      for (let tries = started ? 20 : 45; tries && !stale(); tries--) {
        await pause(2000);
        const now = await flawtrail.call<Overview>("overview");
        if (now.fetched?.error || Date.parse(now.fetched?.at ?? "") > before - 3000) break;
      }
      flawtrail.changed();
      if (!stale()) flawtrail.go("", { replace: true });
      if (!stale()) again();
    } catch (e) {
      failed(e);
      b.disabled = false;
    }
  }, "small");
  return make("p", { className: "fetched" }, said, b);
}
let again: () => void = () => undefined;

function turnLine(t: Turn, first: boolean): HTMLElement {
  return make("li", {}, make("div", {}, make("b", {}, link(t.title, () => open(t.box))), make("p", { textContent: t.text })), make("div", { className: "buttons" }, Object.assign(button(t.button, () => open(t.box), first ? "primary" : ""), { ariaLabel: `${t.button}: ${t.title}` })));
}
const cell = (name: string, ...inside: (Node | string)[]) => {
  const td = make("td", {}, ...inside);
  // On a phone every report is a block of its own, where the names over the columns are gone.
  td.dataset.name = name;
  return td;
};
function row(r: Row): HTMLElement {
  return make(
    "tr",
    {},
    cell("Report", link(r.title, () => open(r.box)), make("small", { textContent: `${r.number}, ${r.who || "no name"}, ${day(r.arrived)}` })),
    cell("Status", standing(r.word, r.tone)),
    cell("Theirs", rating(r.theirs, "Not rated")),
    cell("Ours", rating(r.ours, r.open ? "Not yet" : "None")),
    cell("Reply by", r.by ? make("span", { className: r.late ? "danger" : "", textContent: r.late ? `${day(r.by)}, late` : day(r.by) }) : make("span", { className: "muted", textContent: "None" })),
    cell("Finding", r.finding ? link(r.finding.ref, () => flawtrail.open(r.finding!.url)) : make("span", { className: "muted", textContent: "None" })),
  );
}

function numbersOf({ numbers: n, rows }: Overview): HTMLElement | false {
  if (n.firstReply === null) return false;
  const days = (v: number | null) => (v === null ? "None yet" : v < 1 ? "Under a day" : v === 1 ? "1 day" : `${v} days`);
  const one = (value: string, about: string) => make("div", {}, make("dt", { textContent: about }), make("dd", { textContent: value }));
  return make("dl", { className: "numbers" }, one(String(n.waiting), "Waiting for you"), one(days(n.firstReply), "Average first response"), one(days(n.fix), "Average fix"), one(n.real.of ? `${n.real.yes} of ${n.real.of}` : "None yet", "Real vulnerabilities, last 12 months"));
}

function troubles({ fetched, triage }: Overview): (HTMLElement | false)[] {
  if (!fetched) return [];
  const { error, warnings, full, problems } = fetched;
  return [
    !!error && make("p", { className: "problem", textContent: `Reports can't be fetched right now. ${error}` }),
    ...warnings.map((w) => make("p", { className: "problem severe", textContent: w })),
    full && make("p", { className: "problem" }, "New reports wait on the page's server, because 200 already wait in the inbox. ", link("Open the inbox", () => flawtrail.open("/inbox"))),
    triage &&
      !!problems.length &&
      make(
        "div",
        { className: "problem" },
        make("p", { textContent: problems.length === 1 ? "One message couldn't be read. It is still on the page's server." : `${problems.length} messages couldn't be read. They are still on the page's server.` }),
        make("ul", {}, ...problems.map((p) => make("li", {}, make("div", {}, make("b", { textContent: `${p.number}, ${time(p.at)}` }), make("p", { textContent: p.why })), make("div", { className: "buttons" }, button("Try again", () => act("tryAgain", { box: p.box }), "small"), button("Delete it there", () => act("discard", { box: p.box, id: p.id }), "small"))))),
      ),
  ];
}
async function act(call: string, input: unknown): Promise<void> {
  try {
    await flawtrail.call(call, input);
    flawtrail.toast(call === "tryAgain" ? "Flawtrail tries again now." : "Deleted.");
    again();
  } catch (e) {
    failed(e);
  }
}

export function drawList(root: HTMLElement, seen: Overview, stale: () => boolean, reload: () => void): void {
  again = reload;
  const { turns, rows } = seen;
  const table = make("div", { className: "card" });
  const draw = () => {
    const wanted = words.trim().toLowerCase();
    const shown = rows.filter((r) => (which === "all" || r.open === (which === "open")) && (!wanted || [r.title, r.number, r.who, r.word, r.finding?.ref ?? "", r.ours ? severityName(r.ours.severity) : ""].join(" ").toLowerCase().includes(wanted)));
    const head = make("tr", {}, ...["Report", "Status", "Their severity", "Our severity", "Reply by", "Finding"].map((textContent) => make("th", { textContent, scope: "col" })));
    table.replaceChildren(shown.length ? make("table", {}, make("thead", {}, head), make("tbody", {}, ...shown.map(row))) : make("p", { className: "none-here", textContent: wanted ? "No report matches that." : which === "closed" ? "No closed reports." : "No open reports." }));
  };
  const search = make("input", { type: "search", placeholder: "Search", value: words, ariaLabel: "Search reports" });
  search.addEventListener("input", () => ((words = search.value), draw()));
  draw();

  const todo = section("To do", !!seen.fetched && fetching(seen, stale));
  todo.append(...troubles(seen).filter((x) => !!x), make("ul", { className: "card" }, ...(turns.length ? turns.map((t, i) => turnLine(t, !i)) : [make("li", {}, make("div", {}, make("b", { textContent: "Nothing to do" }), make("p", { textContent: rows.length ? "Nobody waits for a reply." : "When somebody reports a vulnerability on your page, it appears here and in the inbox." })))])));
  root.append(...[numbersOf(seen), todo].filter((x) => !!x));
  if (!rows.length) return;
  const all = section("Reports", make("div", { className: "filters" }, search, pick("Which reports", [["open", "Open"], ["closed", "Closed"], ["all", "All"]], which, (w: Which) => ((which = w), draw()))));
  all.append(table);
  root.append(all);
}
