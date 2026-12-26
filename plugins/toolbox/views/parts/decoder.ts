import { toHex, toText } from "../../src/bytes.ts";
import { guessSteps, runSteps, stepById, STEPS, type Result } from "../../src/decode.ts";
import { $, button, copyButton, make, output, say } from "./dom.ts";

let steps: string[] = [];
/** Counts up with every change, so a slow answer to an older one is dropped. */
let run = 0;

const input = () => $<HTMLTextAreaElement>("decoder-input").value;

function resultOf(id: string, result: Result | undefined): Node[] {
  if (!result) return [make("p", { className: "muted", textContent: "Waits for the step before it." })];
  if ("error" in result) return [make("p", { className: "error", textContent: result.error })];
  const text = toText(result.bytes);
  const shown = text ?? toHex(result.bytes, " ");
  const what = `the result of ${stepById(id).name}`;
  return [...(text === null ? [make("p", { className: "muted", textContent: `${result.bytes.length} bytes that aren't text, as hex:` })] : []), ...(shown ? output(shown) : [make("p", { className: "muted", textContent: "Empty." })]), make("p", {}, copyButton(what, () => shown))];
}

function card(id: string, i: number, result: Result | undefined): HTMLElement {
  const { name } = stepById(id);
  const move = (to: number) => () => {
    steps.splice(to, 0, ...steps.splice(i, 1));
    // The buttons are new now. Whoever used the keyboard goes on from the same step.
    void show().then(() => $("decoder-steps").children[to]?.querySelector<HTMLElement>(`button:not(:disabled)`)?.focus());
  };
  const up = button("Up", move(i - 1), `Move ${name} up`);
  const down = button("Down", move(i + 1), `Move ${name} down`);
  up.disabled = i === 0;
  down.disabled = i === steps.length - 1;
  const remove = button(
    "Remove",
    () => {
      steps.splice(i, 1);
      void show().then(() => ($("decoder-steps").children[Math.min(i, steps.length - 1)]?.querySelector<HTMLElement>("button:not(:disabled)") ?? $("decoder-step")).focus());
    },
    `Remove ${name}`,
  );
  return make("li", { className: "card" }, make("div", { className: "head" }, make("h2", { textContent: `${i + 1}. ${name}` }), make("div", { className: "row" }, up, down, remove)), ...resultOf(id, result));
}

async function show(): Promise<void> {
  const mine = ++run;
  let results: Result[] = [];
  let problem = "";
  try {
    if (input()) results = await runSteps(input(), steps);
  } catch (e) {
    problem = (e as Error).message;
  }
  if (mine !== run) return;
  $("decoder-steps").replaceChildren(...steps.map((id, i) => card(id, i, results[i])));
  $("decoder-clear").hidden = !steps.length;
  const last = results.at(-1);
  if (problem) say("decoder-status", problem, "error");
  else if (!last) say("decoder-status", steps.length ? "Paste some text to see what comes out." : "");
  else if ("error" in last) say("decoder-status", `Step ${results.length} doesn't work: ${last.error}`, "error");
  else say("decoder-status", `${steps.length === 1 ? "The step works" : `All ${steps.length} steps work`}.`);
}

export function decoder(): void {
  const groups = [...new Set(STEPS.map((s) => s.group))];
  $("decoder-step").append(...groups.map((label) => make("optgroup", { label }, ...STEPS.filter((s) => s.group === label).map((s) => make("option", { value: s.id, textContent: s.name })))));

  $("decoder-input").addEventListener("input", () => void show());
  $("decoder-add").addEventListener("click", () => {
    steps.push($<HTMLSelectElement>("decoder-step").value);
    void show();
  });
  $("decoder-clear").addEventListener("click", () => {
    steps = [];
    void show();
    $("decoder-step").focus();
  });
  $("decoder-guess").addEventListener("click", async () => {
    const guessed = await guessSteps(input());
    if (guessed.length) {
      steps = guessed;
      return show();
    }
    say("decoder-status", input() ? "No step fits. It may be readable already, encrypted or a hash. For a token with two dots, use the JWT tab." : "Paste some text first.");
  });
}
