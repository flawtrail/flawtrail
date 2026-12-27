import { flawtrail } from "@flawtrail/plugin-kit/view";
import { nameOf, pageOf, search, TACTICS } from "../src/list.ts";
import { ABOUT } from "../src/notice.ts";
import type { OnFinding } from "../src/server.ts";
import { $, busy, button, fail, link, make, some } from "./parts/dom.ts";

// The techniques of one finding, and choosing them. The list of all techniques
// comes with the screen, so searching asks nobody.

const SHOWN = 40;
let screen: OnFinding;

const technique = (t: { id: string; name: string; detail: string }, does: HTMLButtonElement | null) =>
  make("li", { className: "technique" }, make("div", {}, titled(t), make("p", { className: "muted", textContent: t.detail })), ...(does ? [does] : []));
function titled(t: { id: string; name: string }) {
  const b = link("", screen?.chosen.find((m) => m.id === t.id)?.url ?? pageOf(t.id));
  b.append(make("span", { className: "id", textContent: t.id }), ` ${t.name}`);
  return b;
}
const change = (b: HTMLButtonElement, input: { add?: string; remove?: string }) => busy(b, async () => draw(await flawtrail.call<OnFinding>("change", input)));
const adds = (t: { id: string; name: string }) => button("Add", (b) => void change(b, { add: t.id }), { className: "small", ariaLabel: `Add ${t.id} ${t.name}` });

function draw(next: OnFinding) {
  screen = next;
  const { chosen, suggestions, mayChoose } = screen;
  $("chosen").replaceChildren(
    ...(chosen.length
      ? chosen.map((m) => technique({ ...m, detail: m.tactics.map((t) => t.name).join(", ") }, mayChoose ? button("Remove", (b) => void change(b, { remove: m.id }), { className: "small", ariaLabel: `Remove ${m.id} ${m.name}` }) : null))
      : [make("li", { className: "muted", textContent: mayChoose ? "No technique yet. Add what an attacker would use this for." : "No technique yet." })]),
  );
  $("suggested").hidden = !suggestions.length;
  $("suggestions").replaceChildren(...suggestions.map((s) => technique({ ...s, detail: `From ${s.why}` }, adds(s))));
  $("choose").hidden = !mayChoose;
  if ($<HTMLDetailsElement>("choose").open) results();
}

function results() {
  const words = $<HTMLInputElement>("words").value.trim();
  const tactic = $<HTMLSelectElement>("tactic").value;
  const found = search(words, tactic === "" ? undefined : Number(tactic));
  const has = new Set(screen.chosen.map((m) => m.id));
  $("results").replaceChildren(
    ...found.slice(0, SHOWN).map((t) => {
      const name = nameOf(t);
      const row = technique({ id: t.id, name, detail: t.about }, has.has(t.id) ? null : adds({ id: t.id, name }));
      if (has.has(t.id)) row.append(make("span", { className: "muted", textContent: "Added" }));
      return row;
    }),
  );
  $("found").textContent = !found.length
    ? "No technique has all of these words. Try fewer."
    : found.length > SHOWN
      ? `The first ${SHOWN} of ${some(found.length, "technique")}. Search to find the rest.`
      : some(found.length, "technique");
}

$("tactic").append(...TACTICS.map((t, i) => make("option", { value: String(i), textContent: t.name })));
$("words").addEventListener("input", results);
$("tactic").addEventListener("change", results);
$("choose").addEventListener("toggle", () => $<HTMLDetailsElement>("choose").open && results());
$("notice").textContent = ABOUT;

await flawtrail.ready;
try {
  draw(await flawtrail.call<OnFinding>("show"));
} catch (e) {
  $("chosen").replaceChildren();
  fail((e as Error).message);
}
