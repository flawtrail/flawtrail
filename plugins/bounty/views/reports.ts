import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Overview, ShownRow } from "../src/server.ts";
import type { Item } from "../src/turn.ts";

// Whose turn it is, and where every report stands. The thinking is in ../src;
// this draws it, and opens Flawtrail's own window for whatever has to be read.

const $ = (id: string) => document.getElementById(id)!;
/** Titles come from anywhere, so everything goes in as text. */
function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}
function button(text: string, press: () => unknown, className = ""): HTMLButtonElement {
  const b = make("button", { textContent: text, className });
  b.addEventListener("click", () => void press());
  return b;
}

type Which = "open" | "closed" | "all";
let seen: Overview | null = null;
let which: Which = "open";
let unfolded = false;
/** What was put away since the page was opened, and can be put back. */
const settled = new Map<string, Item>();

const failed = (e: unknown) => flawtrail.toast((e as Error).message, "error");
const newEngagement = (name = "") => flawtrail.open(`/engagements?new=1&kind=bug_bounty${name && `&title=${encodeURIComponent(name)}`}`);

// ── Your turn ──

const DONE: Partial<Record<Item["kind"], string>> = { read: "Put away", remove: "Removed", ask: "Done" };

async function settle(item: Item, done: boolean): Promise<void> {
  try {
    await flawtrail.call("settle", { id: item.id, done });
    if (done) settled.set(item.id, item);
    else settled.delete(item.id);
    flawtrail.changed();
    await load();
  } catch (e) {
    failed(e);
  }
}
async function open(item: Item): Promise<void> {
  if (!item.opens) return settle(item, true);
  try {
    if (await flawtrail.review("request" in item.opens ? { request: item.opens.request } : { tool: item.opens.tool, input: { finding: item.finding } })) await load();
  } catch (e) {
    failed(e);
  }
}

function line(item: Overview["items"][number], primary: boolean): HTMLElement {
  const press = () => {
    if (!item.rest) return open(item);
    unfolded = !unfolded;
    draw();
  };
  const act = button(item.rest && unfolded ? "Hide them" : item.button, press, primary ? "primary" : "");
  if (item.rest) act.ariaExpanded = String(unfolded);
  const title = make("b", {}, item.finding ? button(item.title, () => flawtrail.open(`/findings/${item.finding}`), "link") : item.title);
  return make("li", {}, make("div", {}, title, make("p", { textContent: item.text })), make("div", { className: "buttons" }, ...(item.putAway ? [button(item.putAway, () => settle(item, true))] : []), act));
}
function drawTurn({ items, programmes }: Overview): void {
  const back = [...settled.values()].filter((s) => !items.some((i) => i.id === s.id)).map((s) => make("li", { className: "settled" }, make("div", { textContent: `${DONE[s.kind] ?? "Done"}: ${s.title}` }), button("Undo", () => settle(s, false), "small")));
  const lines = items.flatMap((item, i) => {
    const all = [line(item, i === 0)];
    if (item.rest && unfolded) for (const one of item.rest) all.push(Object.assign(line(one, false), { className: "rest" }));
    return all;
  });
  const nothing = () => make("li", {}, make("div", {}, make("b", { textContent: "Nothing waits for you" }), make("p", { textContent: "Questions, checks and reports that are ready show up here." })));
  $("items").replaceChildren(...lines, ...back, ...(lines.length || back.length ? [] : programmes ? [nothing()] : start()));
}

/** How to begin, for whoever has no programme yet. */
function start(): HTMLElement[] {
  const step = (title: string, text: string, ...act: HTMLElement[]) => make("li", {}, make("div", {}, make("b", { textContent: title }), make("p", { textContent: text })), make("div", { className: "buttons" }, ...act));
  const { platforms, loose, settings } = seen!;
  return [
    ...(platforms.length ? [] : [step("Add your HackerOne or Bugcrowd token", "Flawtrail then fetches where your reports stand. An administrator does this once, in the settings of this plugin.", button("Open the settings", () => flawtrail.open(settings), "primary"))]),
    step("Make an engagement for each programme", loose.length ? "The programmes you handed something in to are below. One engagement for each keeps its findings, scope and notes together." : "Choose Bug bounty as its type. It keeps the findings, scope and notes of one programme together.", ...(loose.length ? [] : [button("New engagement", () => newEngagement(), platforms.length ? "primary" : "")])),
  ];
}

// ── Reports ──

const row = (r: ShownRow) =>
  make(
    "tr",
    {},
    make("td", {}, button(r.title, () => flawtrail.open(`/findings/${r.finding}`), "link"), make("small", { textContent: r.where })),
    make("td", {}, make("span", { className: `stands ${r.tone}`, textContent: r.word }), make("small", { className: r.lineTone, textContent: r.line })),
    make("td", {}, make("span", { className: `severity ${r.severity}`, textContent: r.rating }), ...(r.theySay ? [make("small", { textContent: r.theySay })] : [])),
    make("td", { className: `check ${r.check.tone}`, textContent: r.check.text }),
    make("td", { className: r.paid ? "paid" : "paid none", textContent: r.paid || "–" }),
  );

function drawReports({ rows, counts, programmes }: Overview): void {
  $("reports").hidden = !programmes;
  const closed = rows.some((r) => !r.open);
  $("which").hidden = !closed;
  const shown = rows.filter((r) => !closed || which === "all" || r.open === (which === "open"));
  for (const b of $("which").querySelectorAll("button")) b.ariaPressed = String(b.dataset.value === which);
  const strong = (text: string | number) => make("strong", { textContent: String(text) });
  $("counts").replaceChildren(strong(counts.open), " open, ", strong(counts.accepted), " accepted", ...(counts.paid ? [", ", strong(counts.paid), " paid this year"] : counts.paidEver ? [", ", strong(counts.paidEver), " paid in all"] : []));
  const head = make("tr", {}, ...["Finding", "Where it stands", "Rating", "Last check", "Paid"].map((textContent) => make("th", { textContent, scope: "col" })));
  $("table").replaceChildren(shown.length ? make("table", {}, make("thead", {}, head), make("tbody", {}, ...shown.map(row))) : make("p", { className: "none-here", textContent: rows.length ? `No ${which} reports.` : "The findings of your programmes show up here, from the first draft to the bounty." }));
}

async function bring(engagement: string): Promise<void> {
  try {
    if (await flawtrail.review({ tool: "bring_in", input: { engagement } })) await load();
  } catch (e) {
    failed(e);
  }
}
function drawMissing({ unfiled, loose }: Overview): void {
  const reports = (n: number) => (n === 1 ? "One report has" : `${n} reports have`);
  const lines = [
    ...unfiled.map((u) => make("li", {}, make("div", {}, make("b", { textContent: u.name }), make("p", { textContent: `${reports(u.count)} no finding here yet.` })), button("Bring them in", () => bring(u.engagement)))),
    ...loose.map((l) => make("li", {}, make("div", {}, make("b", { textContent: l.name }), make("p", { textContent: `${l.reports === 1 ? "One report" : `${l.reports} reports`} on ${l.platform}, and no engagement for it.` })), button("Make an engagement", () => newEngagement(l.name)))),
  ];
  $("outside").hidden = !lines.length;
  $("missing").replaceChildren(...lines);
}

// ── Fetching ──

function since(at: string): string {
  const minutes = Math.round((Date.now() - Date.parse(at)) / 60_000);
  if (minutes < 1) return "Fetched just now";
  if (minutes < 90) return `Fetched ${minutes === 1 ? "a minute" : `${minutes} minutes`} ago`;
  const hours = Math.round(minutes / 60);
  return hours < 36 ? `Fetched ${hours} hours ago` : `Fetched ${Math.round(hours / 24)} days ago`;
}
let fetching = false;
function drawFetched({ platforms, fetched }: Overview): void {
  $("fetch").hidden = !platforms.length;
  if (!fetching) $("fetched").textContent = platforms.length && fetched ? since(fetched.at) : "";
  $("problems").hidden = !fetched?.problems.length;
  $("problems").textContent = fetched?.problems.join(" ") ?? "";
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Flawtrail fetches in the background, so this looks now and then whether it is through. */
async function fetchNow(): Promise<void> {
  const before = seen?.fetched?.at ?? "";
  fetching = true;
  ($("fetch") as HTMLButtonElement).disabled = true;
  $("fetched").textContent = "Fetching…";
  try {
    const { started } = await flawtrail.call<{ started: boolean }>("fetchNow");
    if (!started) $("fetched").textContent = "Fetched a moment ago. Once more within a minute…";
    for (let tries = started ? 20 : 45; tries && (seen?.fetched?.at ?? "") <= before; tries--) {
      await pause(2_000);
      await load();
    }
    flawtrail.changed();
  } catch (e) {
    failed(e);
  } finally {
    fetching = false;
    ($("fetch") as HTMLButtonElement).disabled = false;
    if (seen) drawFetched(seen);
  }
}

// ── The page ──

function draw(): void {
  if (!seen) return;
  drawTurn(seen);
  drawReports(seen);
  drawMissing(seen);
  drawFetched(seen);
}
async function load(): Promise<void> {
  try {
    seen = await flawtrail.call<Overview>("overview");
    $("error").hidden = true;
    draw();
  } catch (e) {
    $("error").replaceChildren(`${(e as Error).message} `, button("Try again", load, "small"));
    $("error").hidden = false;
    if (!seen) $("items").replaceChildren();
  }
  document.querySelector("main")!.ariaBusy = "false";
}

for (const b of $("which").querySelectorAll("button"))
  b.addEventListener("click", () => {
    which = b.dataset.value as Which;
    draw();
  });
$("fetch").addEventListener("click", () => void fetchNow());
void load();
setInterval(() => seen && !fetching && drawFetched(seen), 60_000);
