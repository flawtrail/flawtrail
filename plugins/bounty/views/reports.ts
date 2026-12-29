import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Overview, ShownProgramme, ShownRow } from "../src/server.ts";
import type { Item } from "../src/turn.ts";

// What has to be done, and where every report stands. The thinking is in ../src;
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
/** The lines that were opened to show each one in them. */
const unfolded = new Set<string>();
/** What was put away since the page was opened, and can be put back. */
const settled = new Map<string, Item>();

const failed = (e: unknown) => flawtrail.toast((e as Error).message, "error");
const newEngagement = () => flawtrail.open("/engagements?new=1&kind=bug_bounty");

// ── To do ──

const DONE: Partial<Record<Item["kind"], string>> = { read: "Removed from the list", stop: "Removed from the list", scope: "Removed from the list", remove: "Removed", ask: "Done" };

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
  if ("page" in item.opens) return void flawtrail.open(item.opens.page);
  try {
    if (await flawtrail.review("request" in item.opens ? { request: item.opens.request } : { tool: item.opens.tool, input: { finding: item.finding } })) await load();
  } catch (e) {
    failed(e);
  }
}

function line(item: Overview["items"][number], primary: boolean): HTMLElement {
  const press = () => {
    if (!item.rest) return open(item);
    if (!unfolded.delete(item.id)) unfolded.add(item.id);
    draw();
  };
  const act = button(item.rest && unfolded.has(item.id) ? "Hide them" : item.button, press, primary ? "primary" : "");
  if (item.rest) act.ariaExpanded = String(unfolded.has(item.id));
  const title = make("b", {}, item.finding ? button(item.title, () => flawtrail.open(`/findings/${item.finding}`), "link") : item.title);
  return make("li", {}, make("div", {}, title, make("p", { textContent: item.text })), make("div", { className: "buttons" }, ...(item.putAway ? [button(item.putAway, () => settle(item, true))] : []), act));
}
function drawTurn({ items, programmes }: Overview): void {
  const back = [...settled.values()].filter((s) => !items.some((i) => i.id === s.id)).map((s) => make("li", { className: "settled" }, make("div", { textContent: `${DONE[s.kind] ?? "Done"}: ${s.title}` }), button("Undo", () => settle(s, false), "small")));
  const lines = items.flatMap((item, i) => {
    const all = [line(item, i === 0)];
    if (item.rest && unfolded.has(item.id)) for (const one of item.rest) all.push(Object.assign(line(one, false), { className: "rest" }));
    return all;
  });
  const nothing = () => make("li", {}, make("div", {}, make("b", { textContent: "Nothing to do" }), make("p", { textContent: "Questions, checks and reports that are ready to submit appear here." })));
  $("items").replaceChildren(...lines, ...back, ...(lines.length || back.length ? [] : programmes.length ? [nothing()] : start()));
}

/** How to begin, for whoever has no programme yet. */
function start(): HTMLElement[] {
  const step = (title: string, text: string, ...act: HTMLElement[]) => make("li", {}, make("div", {}, make("b", { textContent: title }), make("p", { textContent: text })), make("div", { className: "buttons" }, ...act));
  const { platforms, loose, settings } = seen!;
  return [
    ...(platforms.length ? [] : [step("Add your HackerOne or Bugcrowd token", "Flawtrail then fetches where your reports stand. An administrator does this once, in the settings of this plugin.", button("Open the settings", () => flawtrail.open(settings), "primary"))]),
    step("Create an engagement for each programme", loose.length ? "The programmes you submitted reports to are below. One press creates the engagement and imports its reports." : "Choose Bug bounty as its type. It keeps the findings, scope and notes of one programme together.", ...(loose.length ? [] : [button("New engagement", () => newEngagement(), platforms.length ? "primary" : "")])),
  ];
}

// ── Reports ──

/** For what their API doesn't tell, such as that it is a duplicate, or what they wrote. */
async function record(r: ShownRow): Promise<void> {
  try {
    if (await flawtrail.review({ tool: "record_report", input: { finding: r.finding } })) await load();
  } catch (e) {
    failed(e);
  }
}
const row = (r: ShownRow) =>
  make(
    "tr",
    {},
    make("td", {}, button(r.title, () => flawtrail.open(`/findings/${r.finding}`), "link"), make("small", { textContent: r.where })),
    make("td", {}, make("div", { className: "standing" }, make("span", { className: `stands ${r.tone}`, textContent: r.word }), ...(r.canChange ? [Object.assign(button("Change", () => record(r), "link quiet"), { ariaLabel: `Change the status of “${r.title}”` })] : [])), make("small", { className: r.lineTone, textContent: r.line }), ...(r.setBy ? [make("small", { textContent: r.setBy })] : [])),
    make("td", {}, make("span", { className: `severity ${r.severity}`, textContent: r.rating }), ...(r.theySay ? [make("small", { textContent: r.theySay })] : [])),
    make("td", { className: `check ${r.check.tone}`, textContent: r.check.text }),
    make("td", { className: r.paid ? "paid" : "paid none", textContent: r.paid || "–" }),
  );

function drawReports({ rows, counts, programmes }: Overview): void {
  $("reports").hidden = !programmes.length;
  const closed = rows.some((r) => !r.open);
  $("which").hidden = !closed;
  const shown = rows.filter((r) => !closed || which === "all" || r.open === (which === "open"));
  for (const b of $("which").querySelectorAll("button")) b.ariaPressed = String(b.dataset.value === which);
  const strong = (text: string | number) => make("strong", { textContent: String(text) });
  $("counts").replaceChildren(strong(counts.open), " open, ", strong(counts.accepted), " accepted", ...(counts.paid ? [", ", strong(counts.paid), " paid this year"] : counts.paidEver ? [", ", strong(counts.paidEver), " paid in total"] : []));
  const head = make("tr", {}, ...["Finding", "Status", "Rating", "Last check", "Paid"].map((textContent) => make("th", { textContent, scope: "col" })));
  $("table").replaceChildren(shown.length ? make("table", {}, make("thead", {}, head), make("tbody", {}, ...shown.map(row))) : make("p", { className: "none-here", textContent: rows.length ? `No ${which} reports.` : "The findings of your programmes show up here, from the first draft to the bounty." }));
}

// ── Programmes ──

/** What is going on with one right now: its engagement, or its key while it has none. */
const busy = new Map<string, string>();
const SHOWN = 6;
let allShown = false;
const some = (n: number) => (n === 1 ? "1 report" : `${n} reports`);
const every = (n: number, what = "") => (n === 2 ? "Import both" : `Import all ${n}`) + what;

/** Brings in what has no finding, a few at a time. Flawtrail does the rest by itself when somebody leaves the page. */
async function bring(engagement: string, name: string, total: number): Promise<void> {
  let left = total;
  try {
    while (left) {
      busy.set(engagement, total === 1 ? "Importing…" : `Imported ${total - left} of ${total}…`);
      draw();
      const now = await flawtrail.call<{ left: number }>("bring", { engagement });
      if (now.left >= left) break;
      left = now.left;
      await load();
    }
    if (left < total) flawtrail.toast(`Imported ${some(total - left)} of ${name}.`);
  } catch (e) {
    failed(e);
  } finally {
    busy.delete(engagement);
    flawtrail.changed();
    await load();
  }
}
async function setUp(which: Overview["loose"]): Promise<void> {
  for (const l of which) busy.set(l.key, "Waiting…");
  for (const { key, name } of which) {
    busy.set(key, "Creating the engagement…");
    draw();
    try {
      const { engagement, reports } = await flawtrail.call<{ engagement: string; reports: number }>("setUp", { key });
      busy.delete(key);
      await load();
      await bring(engagement, name, reports);
    } catch (e) {
      busy.delete(key);
      failed(e);
      draw();
    }
  }
}
type Way = "scope" | "auto" | "accept";
/** Shows at once what was pressed, and takes it back when that doesn't work. */
async function change(p: ShownProgramme, way: Way): Promise<void> {
  p[way] = !p[way];
  draw();
  try {
    const { accepted } = await flawtrail.call<{ accepted: number }>("setWays", { engagement: p.engagement, [way]: p[way] });
    if (accepted) flawtrail.toast(`Accepted ${some(accepted)} of ${p.name}.`);
    if (way === "auto" && p.auto && p.unfiled) return await bring(p.engagement, p.name, p.unfiled);
  } catch (e) {
    failed(e);
  }
  await load();
}

const working = (id: string) => make("p", { className: "working", role: "status", textContent: busy.get(id)! });
function toggle(p: ShownProgramme, way: Way, label: string): HTMLElement {
  const b = make("button", { className: "toggle", role: "switch", ariaChecked: String(p[way]), ariaLabel: `${label}, ${p.name}`, disabled: !p.canChange }, make("span", { textContent: label }), make("i"));
  b.dataset.at = `${p.engagement} ${way}`;
  b.addEventListener("click", () => void change(p, way));
  return b;
}
const WAYS: [Way, string][] = [["scope", "Keep the scope up to date"], ["auto", "Import new reports"], ["accept", "Skip triage"]];
function programme(p: ShownProgramme): HTMLElement {
  const said = make("p", { textContent: p.where });
  if (p.closed) said.append(". The engagement is closed");
  if (p.unfiled) said.append(`. ${some(p.unfiled)} there ${p.unfiled === 1 ? "has" : "have"} no finding yet`);
  if (p.triage) said.append(". ", button(`${p.triage} ${p.triage === 1 ? "waits" : "wait"} in triage`, () => flawtrail.open(`/engagements/${p.engagement}/triage`), "link quiet"));
  const act = busy.has(p.engagement) ? [working(p.engagement)] : p.unfiled && p.canChange ? [button(p.unfiled === 1 ? "Import" : `Import ${p.unfiled}`, () => bring(p.engagement, p.name, p.unfiled), "small")] : [];
  return make(
    "li",
    {},
    make("div", {}, make("b", {}, button(p.name, () => flawtrail.open(`/engagements/${p.engagement}`), "link")), said),
    make("div", { className: "act" }, ...act),
    ...(p.followed && !p.closed ? WAYS.map(([way, label]) => toggle(p, way, label)) : [make("p", { className: "by-hand", textContent: p.closed ? "" : "You record its reports yourself" })]),
  );
}
function loose(l: Overview["loose"][number], primary: boolean): HTMLElement {
  const text = `${some(l.reports)} on ${l.platform} without an engagement here. This creates one and imports ${l.reports === 1 ? "it" : l.reports === 2 ? "both" : "them all"}.`;
  const act = busy.has(l.key) ? working(l.key) : button(l.reports === 1 ? "Import" : every(l.reports), () => setUp([l]), primary ? "primary" : "");
  return make("li", { className: "loose" }, make("div", {}, make("b", { textContent: l.name }), make("p", { textContent: text })), make("div", { className: "act" }, act));
}
function drawProgrammes({ programmes, loose: without, items }: Overview): void {
  const focused = (document.activeElement as HTMLElement | null)?.dataset.at;
  const shown = allShown || programmes.length <= SHOWN + 1 ? programmes : programmes.slice(0, SHOWN);
  const ways = shown.some((p) => p.followed && !p.closed);
  const idle = without.filter((l) => !busy.has(l.key));
  $("programmes").hidden = !programmes.length && !without.length;
  $("hint").hidden = !ways;
  $("all").replaceChildren(...(idle.length > 1 ? [button(every(idle.length, " programmes"), () => setUp(idle), "small")] : []));
  $("list").replaceChildren(
    ...without.map((l, i) => loose(l, !i && idle.length === 1 && !items.length)),
    ...(ways ? [make("li", { className: "names", ariaHidden: "true" }, ...WAYS.map(([, textContent]) => make("span", { textContent })))] : []),
    ...shown.map(programme),
    ...(shown.length < programmes.length ? [make("li", { className: "more" }, button(`Show all ${programmes.length}`, () => ((allShown = true), draw()), "small"))] : []),
  );
  if (focused) document.querySelector<HTMLElement>(`[data-at="${focused}"]`)?.focus();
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
    if (!started) $("fetched").textContent = "Fetching again within a minute…";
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

/** Drawing makes every button anew, and a press would miss the one it began on. So drawing waits until it is over. */
let held = false;
let late = false;
let release: ReturnType<typeof setTimeout> | undefined;
addEventListener("pointerdown", () => {
  clearTimeout(release);
  held = true;
});
const over = (after: number) => () => {
  clearTimeout(release);
  release = setTimeout(() => {
    held = false;
    if (late) draw();
  }, after);
};
// A tap on a phone clicks a moment after the finger is up.
addEventListener("pointerup", over(300));
for (const end of ["click", "pointercancel", "blur"]) addEventListener(end, over(0));

function draw(): void {
  if (!seen) return;
  late = held;
  if (late) return;
  drawTurn(seen);
  drawProgrammes(seen);
  drawReports(seen);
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
