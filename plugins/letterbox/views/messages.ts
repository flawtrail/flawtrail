import { flawtrail } from "@flawtrail/plugin-kit/view";
import { button, choose, day, field, make, standing, sure, today } from "./dom.ts";
import { type Draft, languageName, openDraft, publishBar } from "./draft.ts";

// What stands at the top of the page for a while, such as that everybody is away at Christmas.

interface Announcement {
  kind: "away" | "known" | "closed" | "news";
  from?: string;
  until?: string;
  text?: string | Record<string, string>;
}
const KINDS = [
  ["away", "Away", "Your response dates move, and the page says so."],
  ["known", "Known issue", "Something that people don't need to report."],
  ["closed", "Closed for new reports", "The form is closed. People can still write in reports they have sent."],
  ["news", "News", "Anything else."],
] as const;
const kindName = (k: string) => KINDS.find(([x]) => x === k)?.[1] ?? k;
/** 12-22 is every year. */
const short = (d: string) => new Date(`${d.length === 5 ? "2028-" : ""}${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

function when({ from, until }: Announcement): string {
  const every = (from ?? until)?.length === 5;
  const show = every ? short : day;
  return [from && until ? `${show(from)} to ${show(until)}` : from ? `From ${show(from)}` : until ? `Until ${show(until)}` : "Until you remove it", every && "every year"].filter(Boolean).join(", ");
}
/** The text as it reads on the page, without the marks for bold. */
const shown = (text: string, { until }: Announcement) => text.replaceAll("**", "").replaceAll("{end}", until ? short(until) : "{end}").replaceAll("{response date}", "the response date");
function now({ from, until }: Announcement): [word: string, tone: string] {
  const t = today();
  const at = (from ?? until)?.length === 5 ? t.slice(5) : t;
  const inside = from && until && from > until ? at >= from || at <= until : (!from || at >= from) && (!until || at <= until);
  if (inside) return ["On the page", "success"];
  return at.length === 10 && until && until < at ? ["Over", "neutral"] : ["Later", "info"];
}

export async function drawMessages(root: HTMLElement, stale: () => boolean, reload: () => void): Promise<void> {
  const d = await openDraft();
  if (stale()) return;
  if (!d.state.page) return void root.append(make("p", { className: "none-here" }, "Make the page first. ", button("Go to Setup", () => flawtrail.go("setup"), "small")));
  const all = () => (d.get(["messages"]) as Announcement[] | undefined) ?? [];
  const box = make("div");
  const list = () => {
    box.replaceChildren(
      make("div", { className: "head" }, make("p", { className: "muted", textContent: "An announcement is at the top of the page on the days you choose." }), all().length < 30 && button("New announcement", () => edit(null))),
      make("ul", { className: "card" }, ...(all().length ? all().map((a, i) => {
        const [word, tone] = now(a);
        return make("li", {}, make("div", {}, make("b", { textContent: kindName(a.kind) }), make("p", { textContent: shown(d.say(a.text), a) || (a.kind === "closed" ? "The page's usual text." : a.kind === "away" ? "The page's usual text, with the new response date." : "") }), make("p", { className: "when", textContent: when(a) })), standing(word, tone), make("div", { className: "buttons" }, button("Edit", () => edit(i), "small"), sure("Remove", "Remove it?", "Remove", async () => {
          d.set(["messages"], all().filter((_, x) => x !== i));
          list();
        })));
      }) : [make("li", {}, make("div", {}, make("b", { textContent: "No announcements" }), make("p", { textContent: "Going on holiday? Say so here, and your response dates move with it." })))])),
    );
  };
  const edit = (i: number | null) => {
    const a: Announcement = i === null ? { kind: "away" } : { ...all()[i]! };
    let language = d.language;
    const texts = new Map(d.languages.map((l) => [l, d.say(a.text, l)]));
    const yearly = make("input", { type: "checkbox", checked: (a.from ?? a.until)?.length === 5 });
    const year = String(new Date().getFullYear());
    const full = (x?: string) => (x?.length === 5 ? `${year}-${x}` : (x ?? ""));
    const from = make("input", { type: "date", value: full(a.from) });
    const until = make("input", { type: "date", value: full(a.until) });
    const text = make("textarea", { rows: 4, value: texts.get(language)!, maxLength: 2000 });
    text.addEventListener("input", () => void texts.set(language, text.value));
    const about = make("p", { className: "hint" });
    const say = () => (about.textContent = KINDS.find(([k]) => k === a.kind)![2]);
    const kind = field("Kind", choose(KINDS.map(([k, label]) => [k, label] as const), a.kind, (k) => ((a.kind = k), say())));
    kind.append(about);
    say();
    const wrong = make("p", { className: "error", role: "alert" });
    const keep = button(i === null ? "Add" : "Save", () => {
      const own = [...texts].filter(([, t]) => t.trim());
      const short = (x: string) => (yearly.checked ? x.slice(5) : x);
      if (!own.length && (a.kind === "known" || a.kind === "news")) return (wrong.textContent = "Write the text first.");
      if (yearly.checked && !(from.value && until.value)) return (wrong.textContent = "Every year needs both days.");
      if (!yearly.checked && from.value && until.value && from.value > until.value) return (wrong.textContent = "The last day is before the first.");
      const made: Announcement = { kind: a.kind, ...(from.value && { from: short(from.value) }), ...(until.value && { until: short(until.value) }), ...(own.length && { text: d.languages.length > 1 ? Object.fromEntries(own) : own[0]![1] }) };
      d.set(["messages"], i === null ? [...all(), made] : all().map((x, y) => (y === i ? made : x)));
      list();
    }, "primary");
    const tongues = d.languages.length > 1 && field("Language", choose(d.languages.map((l) => [l, languageName(l)] as const), language, (l) => ((language = l), (text.value = texts.get(l) ?? ""))));
    box.replaceChildren(
      make("div", { className: "card pad narrow" }, make("h2", { textContent: i === null ? "New announcement" : "Edit the announcement" }), kind, tongues, field("Text", text, "{end} becomes the last day, and {response date} the day you reply by. Leave it empty for the page's usual text when you are away or closed."), make("div", { className: "fields" }, field("First day", from), field("Last day", until)), make("label", { className: "check" }, yearly, make("span", { textContent: "Every year" })), wrong, make("div", { className: "row end" }, button("Cancel", list), keep)),
    );
    box.querySelector("select")?.focus();
  };
  root.append(publishBar(d, reload), box);
  list();
}
export type { Draft };
