import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Page, PageState } from "../src/page.ts";
import type { Setup } from "../src/server.ts";
import { busy, button, day, failed, field, make } from "./dom.ts";

// The page while somebody works on it. What they change is saved as they go,
// and nobody outside sees any of it before it is published.

/** The same in every language, or one for each. */
type Words = string | Record<string, string>;
type Path = (string | number)[];
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export class Draft {
  page: Page;
  state: Setup;
  /** The one that texts are written in right now. */
  language: string;
  saved: () => void = () => undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #saving: Promise<void> | null = null;
  #dirty = false;

  constructor(state: Setup) {
    this.state = state;
    this.page = state.page ?? {};
    this.language = this.languages[0]!;
  }
  get languages(): string[] {
    const all = this.page.languages;
    return Array.isArray(all) && all.length ? all.map(String) : ["en"];
  }

  get(path: Path): unknown {
    return path.reduce<unknown>((at, key) => (at as Record<string | number, unknown> | undefined)?.[key], this.page);
  }
  /** Without a value it is taken away, so the page has only what somebody chose. */
  set(path: Path, value: unknown): void {
    const [last, ...before] = path.toReversed() as [string | number, ...Path];
    let at = this.page as Record<string | number, unknown>;
    for (const key of before.toReversed()) at = (at[key] ??= {}) as Record<string | number, unknown>;
    if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete at[last];
    else at[last] = value;
    this.changed();
  }
  say(words: unknown, language = this.language): string {
    return typeof words === "string" ? words : isObject(words) ? String(words[language] ?? "") : "";
  }
  /** Puts a text in, in the language that is chosen. */
  put(words: unknown, text: string): Words | undefined {
    const all = this.languages;
    if (all.length === 1) return text.trim() ? text : undefined;
    const now: Record<string, string> = typeof words === "string" ? Object.fromEntries(all.map((l) => [l, words])) : { ...(words as Record<string, string> | undefined) };
    if (text.trim()) now[this.language] = text;
    else delete now[this.language];
    return Object.keys(now).length ? now : undefined;
  }
  /** Takes a language and its texts away, or adds one. */
  speak(languages: string[]): void {
    const gone = this.languages.filter((l) => !languages.includes(l));
    const clean = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(clean).filter((x) => x !== undefined);
      if (!isObject(v)) return v;
      const keys = Object.keys(v);
      if (!keys.length || !keys.every((k) => /^[a-z]{2,3}(-[A-Z]{2})?$/.test(k))) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
      const left = Object.entries(v).filter(([k]) => !gone.includes(k));
      return left.length > 1 || (left.length && languages.length > 1) ? Object.fromEntries(left) : left[0]?.[1];
    };
    this.page = { ...(clean(this.page) as Page), languages };
    if (!languages.includes(this.language)) this.language = languages[0]!;
    this.changed();
  }

  changed(): void {
    this.#dirty = true;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.save(), 600);
  }
  /** One at a time, and once more when something changed meanwhile. */
  async save(): Promise<void> {
    clearTimeout(this.#timer);
    while (this.#saving) await this.#saving;
    if (!this.#dirty) return;
    this.#dirty = false;
    this.#saving = flawtrail
      .call<PageState>("saveDraft", this.page)
      .then((s) => {
        Object.assign(this.state, s, { page: this.page });
        this.saved();
      })
      .catch((e) => {
        this.#dirty = true;
        failed(e);
      })
      .finally(() => (this.#saving = null));
    await this.#saving;
  }
}

/** The one on the screen, so what was typed last is saved when somebody goes somewhere else. */
let current: Draft | null = null;
export async function openDraft(): Promise<Draft> {
  await current?.save();
  return (current = new Draft(await flawtrail.call<Setup>("setup")));
}
export const leaveDraft = async () => (await current?.save(), (current = null));

/** What the page's server found wrong, a line for each. */
export const problemsOf = (e: unknown): string[] => {
  const [first, ...rest] = (e as Error).message.split("\n").map((l) => l.trim().replace(/^line \d+: /, ""));
  return rest.length ? rest.filter(Boolean) : [first!];
};
export const problemList = (title: string, all: string[]) => make("div", { className: "problem", role: "alert" }, make("p", { textContent: title }), make("ul", { className: "plain" }, ...all.map((textContent) => make("li", { textContent }))));

/** Over everything that belongs to the page: whether it is published, and the button for it. */
export function publishBar(d: Draft, reload: () => void): HTMLElement {
  const said = make("p", { role: "status" });
  const wrong = make("div");
  const go = button("Publish", () =>
    busy(go, "Publishing…", async () => {
      await d.save();
      wrong.replaceChildren();
      try {
        await flawtrail.call("publish");
        flawtrail.toast("Published.");
        reload();
      } catch (e) {
        wrong.replaceChildren(problemList("The page can't be published yet.", problemsOf(e)));
      }
    }).then(draw), "primary");
  const draw = () => {
    const { publishedAt: at, changed, oldKey } = d.state;
    go.disabled = !!at && !changed && !oldKey;
    said.textContent = !at ? "Nobody sees this before you publish it." : oldKey ? "You have new keys. Publish the page again, so that reports are encrypted for them." : changed ? `You have changes that aren't published. The page is from ${day(at)}.` : `Published ${day(at)}.`;
    said.className = oldKey ? "warning" : "muted";
  };
  draw();
  d.saved = draw;
  return make("div", {}, make("div", { className: "bar" }, said, make("div", { className: "buttons" }, !!d.state.publishedAt && button("Open the page", () => flawtrail.open(d.state.address)), go)), wrong);
}

const NAMES = new Intl.DisplayNames(["en"], { type: "language" });
export const languageName = (code: string): string => {
  try {
    return NAMES.of(code) ?? code;
  } catch {
    return code;
  }
};

// ── What goes into the forms ──

export function textField(d: Draft, label: string, path: Path, o: { hint?: string; placeholder?: string; long?: boolean; max?: number; type?: string; plain?: boolean } = {}): HTMLElement {
  const input = o.long ? make("textarea", { rows: 3 }) : make("input", { type: o.type ?? "text" });
  input.maxLength = o.max ?? 5000;
  const now = d.get(path);
  input.value = o.plain ? String(now ?? "") : d.say(now);
  // In a second language, the first one shows what is missing.
  input.placeholder = (!o.plain && d.language !== d.languages[0] ? d.say(now, d.languages[0]) : "") || (o.placeholder ?? "");
  input.addEventListener("input", () => d.set(path, o.plain ? input.value.trim() : d.put(d.get(path), input.value)));
  return field(label, input, o.hint);
}
/** A list with one on each line. The same line in another language stays with it. */
export function linesField(d: Draft, label: string, path: Path, o: { hint?: string; plain?: boolean; rows?: number } = {}): HTMLElement {
  const all = () => (d.get(path) as unknown[] | undefined) ?? [];
  const input = make("textarea", { rows: o.rows ?? 4, value: all().map((x) => (o.plain ? String(x) : d.say(x))).join("\n") });
  input.addEventListener("input", () => {
    const lines = input.value.split("\n");
    const before = [...all()];
    const same = lines.map((l) => {
      const i = before.findIndex((x) => x !== null && d.say(x) === l);
      return i < 0 ? null : before.splice(i, 1, null)[0];
    });
    const now = lines.map((l, i) => (o.plain ? l.trim() || undefined : l.trim() ? (same[i] ?? d.put(lines.length === before.length ? before[i] : undefined, l)) : lines.length === before.length ? d.put(before[i], "") : undefined));
    d.set(path, now.filter((x) => x !== undefined));
  });
  return field(label, input, o.hint ?? "One on each line.");
}

const UNITS = ["working days", "days", "weeks", "months", "hours"] as const;
/** "3 working days". Without a number, the page says nothing about it. */
export function spanField(d: Draft, label: string, path: Path, hint = ""): HTMLElement {
  const now = d.get(path);
  const m = typeof now === "string" ? /^(\d{1,3}) (hour|day|working day|week|month)s?$/i.exec(now.trim()) : null;
  // Written by hand as something else, such as "the next release".
  if (now !== undefined && !m) return textField(d, label, path, { hint });
  const n = make("input", { type: "number", min: "1", max: "365", value: m?.[1] ?? "", placeholder: "–" });
  const unit = make("select", { ariaLabel: `${label}, unit` }, ...UNITS.map((u) => make("option", { value: u, textContent: u })));
  unit.value = m ? `${m[2]!.toLowerCase()}s` : "working days";
  const put = () => d.set(path, Number(n.value) > 0 ? `${Number(n.value)} ${n.value === "1" ? unit.value.slice(0, -1) : unit.value}` : undefined);
  n.addEventListener("input", put);
  unit.addEventListener("change", put);
  const f = field(label, n, hint);
  const row = make("div", { className: "span" });
  n.replaceWith(row);
  row.append(n, unit);
  return f;
}
export function checkField(d: Draft, label: string, path: Path, usual: boolean, hint = ""): HTMLElement {
  const input = make("input", { type: "checkbox", checked: (d.get(path) as boolean | undefined) ?? usual });
  input.addEventListener("change", () => d.set(path, input.checked === usual ? undefined : input.checked));
  return make("label", { className: "check" }, input, make("span", {}, label, !!hint && make("small", { textContent: hint })));
}
/** Rows with a button to add one and to take one away. */
export function rows(d: Draft, path: Path, words: { add: string; remove: string; most: number }, fresh: () => unknown, draw: (path: Path, i: number) => (Node | false)[]): HTMLElement {
  const box = make("div", { className: "rows" });
  const all = () => (d.get(path) as unknown[] | undefined) ?? [];
  const show = (focus = -1) => {
    box.replaceChildren(
      ...all().map((_, i) => {
        const take = button(words.remove, () => (d.set(path, all().filter((_, x) => x !== i)), show()), "small");
        return make("div", { className: "item" }, ...draw([...path, i], i), take);
      }),
      ...(all().length < words.most ? [button(words.add, () => (d.set(path, [...all(), fresh()]), show(all().length - 1)), "small add")] : []),
    );
    if (focus >= 0) box.children[focus]?.querySelector<HTMLElement>("input, textarea, select")?.focus();
  };
  show();
  return box;
}
