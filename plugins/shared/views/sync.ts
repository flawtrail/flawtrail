import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Overview } from "../src/overview.ts";

// The screen in Settings of the plugins that bring assets in: what a sync will do and cost before anybody starts one, how
// far it is, and what went wrong. The plugin writes the words (Overview).

const STYLE = `
body { padding-bottom: 24px; }
main { display: grid; gap: 20px; }
main > * { min-width: 0; margin: 0; }
h2, p, dl, dd { margin: 0; }
.card { display: grid; gap: 14px; padding: 18px 20px; background: var(--sk-panel); border: 1px solid var(--sk-line); border-radius: 10px; }
.card > * { min-width: 0; max-width: 76ch; }
.head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 20px; max-width: none; }
.head > div:first-child { flex: 1 1 260px; min-width: 0; }
.problem, .blocked { padding: 9px 12px; border-radius: 8px; overflow-wrap: anywhere; }
.problem { color: var(--sk-warning); background: var(--sk-warning-soft); }
.blocked { color: var(--sk-ink-2); background: var(--sk-sunken); }
.numbers { display: grid; grid-template-columns: repeat(auto-fill, minmax(8.5rem, 11rem)); gap: 14px 20px; }
.numbers > div { display: flex; flex-direction: column-reverse; justify-content: flex-end; }
dt { color: var(--sk-muted); font-size: 12.5px; }
dd { font-size: 19px; font-weight: 620; letter-spacing: -0.015em; font-variant-numeric: tabular-nums; }
.table { padding: 4px 0; overflow-x: auto; }
.table > table { max-width: none; }
.table th, .table td { padding: 10px 20px; overflow-wrap: anywhere; }
.table tr:last-child td { border-bottom: 0; }
.table th:not(:first-child), .table td:not(:first-child) { text-align: right; font-variant-numeric: tabular-nums; }
`;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string | false)[]): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.filter((c): c is Node | string => !!c));
  return element;
}

const page = make("main");
page.ariaBusy = "true";
page.append(make("p", { className: "muted", textContent: "One moment…" }));
document.head.append(make("style", { textContent: STYLE }));
document.body.append(page);

let language = "en-GB";
/** in 40 minutes, 3 hours ago, or the day when it is further away. */
function when(at: string): string {
  const minutes = Math.round((Date.parse(at) - Date.now()) / 60_000);
  const say = (n: number, unit: Intl.RelativeTimeFormatUnit) => new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" }).format(n, unit);
  if (Math.abs(minutes) < 1) return "just now";
  if (Math.abs(minutes) < 60) return say(minutes, "minute");
  if (Math.abs(minutes) < 36 * 60) return say(Math.round(minutes / 60), "hour");
  return `on ${new Date(at).toLocaleDateString(language, { day: "numeric", month: "long", year: "numeric" })}`;
}

const heading = (o: Overview) => (o.status === "running" ? "A sync is under way" : o.status === "waiting" ? `The sync goes on ${when(o.again!)}` : o.status === "done" ? `The last sync ended ${when(o.ended!)}` : "Nothing has been asked yet");

/** A button that does something and shows what it became. */
function button(text: string, call: string, className = ""): HTMLButtonElement {
  const b = make("button", { type: "button", textContent: text, className });
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      await flawtrail.call(call);
      await draw();
      page.querySelector("h2")?.focus();
    } catch (e) {
      flawtrail.toast((e as Error).message, "error");
      b.disabled = false;
    }
  });
  return b;
}

let shown = "";
let timer: ReturnType<typeof setTimeout> | undefined;
async function draw(): Promise<void> {
  clearTimeout(timer);
  const o = await flawtrail.call<Overview>("overview");
  timer = setTimeout(() => void draw().catch(() => undefined), o.status === "running" ? 15_000 : 60_000);
  const now = JSON.stringify([o, heading(o)]);
  if (now === shown) return;
  shown = now;
  // Whoever reads the screen with a keyboard stays where they are.
  const focus = (document.activeElement as HTMLElement | null)?.textContent;
  page.ariaBusy = "false";
  page.replaceChildren(
    make(
      "section",
      { className: "card" },
      make(
        "div",
        { className: "head" },
        make("div", {}, make("h2", { textContent: heading(o), tabIndex: -1 }), o.results && make("p", { className: "muted", textContent: `${o.results}.` })),
        make("div", { className: "row" }, o.stop && button(o.stop, "stop"), o.start && button(o.start, "start", "primary")),
      ),
      o.problem && make("p", { className: "problem", textContent: o.problem }),
      o.blocked ? make("p", { className: "blocked", textContent: `${o.blocked} Choose whose assets it may look up on this plugin's settings page, under Assets.` }) : make("p", { textContent: [o.next, o.often].filter(Boolean).join(" ") }),
      make("dl", { className: "numbers" }, ...o.numbers.map((n) => make("div", {}, make("dt", { textContent: n.label }), make("dd", { textContent: n.value })))),
      ...o.notes.map((n) => make("p", { className: "muted", textContent: n })),
    ),
    o.table.rows.length
      ? make(
          "section",
          { className: "card table" },
          make("table", {}, make("thead", {}, make("tr", {}, ...o.table.columns.map((c) => make("th", { scope: "col", textContent: c })))), make("tbody", {}, ...o.table.rows.map((r) => make("tr", {}, ...r.map((c) => make("td", { textContent: c })))))),
        )
      : "",
  );
  if (focus) [...page.querySelectorAll("button")].find((b) => b.textContent === focus)?.focus();
}

void flawtrail.ready.then((c) => {
  language = c.language;
  return draw().catch((e: Error) => page.replaceChildren(make("p", { className: "error", role: "alert", textContent: e.message })));
});
