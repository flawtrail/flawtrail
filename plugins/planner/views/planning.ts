import { flawtrail } from "@flawtrail/plugin-kit/view";
import { attention } from "../src/attention.ts";
import { RANGES, USUAL } from "../src/choice.ts";
import { type Day, isoDay, monday, type Span, spanText, today } from "../src/days.ts";
import { canAssign, windowOf } from "../src/engagements.ts";
import { peopleOf } from "../src/people.ts";
import { rowsByEngagement, rowsByPerson } from "../src/rows.ts";
import type { Plan } from "../src/server.ts";
import { showAttention } from "./parts/attention.ts";
import { $, assigning, assigns, button, icon, make } from "./parts/dom.ts";
import { legend } from "./parts/legend.ts";
import { list } from "./parts/list.ts";
import { timeline } from "./parts/timeline.ts";
import { hideTip } from "./parts/tip.ts";

// Who tests what and when. The thinking is in ../src; this keeps what is
// chosen and draws it.

let { group, weeks } = USUAL;
let start = home();
let plan: Plan | null = null;
/** Goes up with every question, so a slow answer can't replace a newer one. */
let asked = 0;

const wide = matchMedia("(min-width: 620px)");
const shown = (): Span => ({ from: start, to: start + weeks * 7 - 1 });

/** This week; with more to show also the one before, for what has just ended. */
function home(): Day {
  return monday(today()) - (weeks > 4 ? 7 : 0);
}

function empty(): HTMLElement {
  const dated = plan!.engagements.some(windowOf);
  const [title, text] = !plan!.engagements.length
    ? ["Nothing is planned", "When you can open an engagement that is planned or running, it shows up here."]
    : dated
      ? [`Nothing ${spanText(shown())}`, "None of the engagements you can open is tested in this time."]
      : ["No engagement has dates yet", "Set the first and last day on an engagement, and it shows up here."];
  return make("div", { className: "empty" }, make("p", { textContent: title }), make("p", { className: "muted", textContent: text }));
}

function draw(): void {
  const now = today();
  const span = shown();
  // "14 Dec 2026 – 14 Mar 2027": it shares a line with the buttons.
  $("shown").textContent = spanText(span).replace(/\p{L}+/gu, (month) => month.slice(0, 3));
  for (const [id, value] of [["group", group], ["weeks", String(weeks)]] as const) for (const b of $(id).querySelectorAll("button")) b.ariaPressed = String(b.dataset.value === value);
  if (!plan) return;

  hideTip();
  // Drawn anew, so whoever is on a bar with the keyboard has to be put back on it.
  const key = (document.activeElement as HTMLElement | null)?.dataset.key;
  const people = peopleOf(plan.engagements, plan.testers, plan.away, now);
  const canPlan = plan.engagements.some(canAssign);
  $("assign").hidden = !canPlan;
  showAttention(attention(plan.engagements, people, now), (day) => go(monday(day) - (weeks > 4 ? 7 : 0)), wide.matches);
  const rows = group === "people" ? rowsByPerson(people, span, now, canPlan) : rowsByEngagement(plan.engagements, people, span, now);
  const caption = `Who tests what, ${spanText(span)}`;
  $("plan").replaceChildren(
    ...(plan.complete ? [] : [make("p", { className: "error", textContent: "There are more engagements than this screen can read, so some older ones are missing." })]),
    ...(rows.some((r) => r.bars.length || r.away.length || r.assign) ? [wide.matches ? timeline(rows, span, now, caption, $("plan").clientWidth) : list(rows, now), legend(wide.matches, rows.some((r) => r.away.length))] : [empty()]),
  );
  if (key) document.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
}

async function load(): Promise<void> {
  const mine = ++asked;
  const { from, to } = shown();
  $("plan").ariaBusy = "true";
  try {
    const answer = await flawtrail.call<Plan>("plan", { from: isoDay(from), to: isoDay(to) });
    if (mine !== asked) return;
    const first = !plan;
    plan = answer;
    $("error").hidden = true;
    if (first && answer.choice && answer.choice.weeks !== weeks) {
      ({ group, weeks } = answer.choice);
      start = home();
      void load();
    } else if (first && answer.choice) ({ group } = answer.choice);
    draw();
  } catch (e) {
    if (mine !== asked) return;
    $("error").replaceChildren(`${(e as Error).message} `, button({ className: "small", textContent: "Try again" }, () => void load()));
    $("error").hidden = false;
    if (!plan) $("plan").replaceChildren();
  }
  if (mine === asked) $("plan").ariaBusy = "false";
}

/** What is planned is already here, so it moves at once. What was delivered follows. */
function go(to: Day): void {
  start = to;
  draw();
  void load();
}
const step = (direction: 1 | -1) => go(start + direction * 7 * RANGES.find((r) => r.weeks === weeks)!.step);

function choose(change: { group?: typeof group; weeks?: number }): void {
  const atHome = start === home();
  ({ group, weeks } = { group, weeks, ...change });
  // Only a convenience for next time, so it may fail quietly.
  void flawtrail.call("remember", { group, weeks }).catch(() => undefined);
  if (change.weeks) go(atHome ? home() : start);
  else draw();
}

$("earlier").append(icon("left"));
$("later").append(icon("right"));
$("earlier").addEventListener("click", () => step(-1));
$("later").addEventListener("click", () => step(1));
$("today").addEventListener("click", () => go(home()));
for (const b of $("group").querySelectorAll("button")) b.addEventListener("click", () => choose({ group: b.dataset.value as typeof group }));
for (const r of RANGES) {
  const b = button({ ariaLabel: r.label }, () => choose({ weeks: r.weeks }), make("span", { className: "long", textContent: r.label }), make("span", { className: "short", textContent: r.short }));
  b.dataset.value = String(r.weeks);
  $("weeks").append(b);
}
$("assign").append(assigns({}, "assign", { className: "primary" }, icon("assign"), "Assign"));
assigning.saved = () => void load();
$("away").append(button({}, () => void flawtrail.timeAway().then((changed) => void (changed && load()), (e: Error) => flawtrail.toast(e.message, "error")), icon("away"), "Time away"));
void flawtrail.ready.then(({ person }) => ($("away").hidden = !person.timeAway));
// Which words fit depends on the width; under 620 pixels it is another picture altogether.
let drawnAt = 0;
new ResizeObserver(([plan]) => {
  const width = Math.round(plan!.contentRect.width);
  if (width === drawnAt) return;
  drawnAt = width;
  draw();
}).observe($("plan"));

draw();
void load();
