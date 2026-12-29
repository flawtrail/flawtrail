import { cursorAt, namesBefore, pathAt, resolve, textAt } from "./cursor";

// What somebody can write where they are in a template. All of it comes from the kit
// (`reference editor --json`) and from the theme's own files.

export interface Arg {
  key: string;
  label: string;
  kind: string;
  help?: string;
  default?: unknown;
  options?: { value: string; label: string }[];
}
export interface Field {
  path: string;
  type: string;
  description?: string;
  example?: string;
  options?: string[];
}
export interface Component {
  name: string;
  label: string;
  description: string;
  args: Arg[];
  /** What the theme's own version of a built-in one can read. */
  reads?: Field[];
}
interface Entry {
  name: string;
  description: string;
}
export interface Reference {
  components: Component[];
  tags: (Entry & { attributes: { name: string; description?: string; values?: string[] }[] })[];
  directives: Entry[];
  /** Templates that are a page or a part of every page, and no tag. */
  pages: Entry[];
  data: Field[];
  helpers: (Entry & { syntax: string })[];
  words: Entry[];
}
/** What this theme brings along. */
export interface Own {
  components: Component[];
  /** The names of its templates. */
  templates: string[];
  /** What is in settings.json, read as s.KEY. */
  settings: Arg[];
}

export interface Suggestion {
  label: string;
  kind: "component" | "tag" | "attribute" | "value" | "field" | "function" | "word";
  /** Beside it in the list. */
  detail: string;
  about: string;
  /** Written instead of the label. $1 is where the cursor goes. */
  insert?: string;
}
export interface Suggestions {
  /** Where what they replace starts. */
  from: number;
  list: Suggestion[];
}

const PREFIX = "theme-";
/** Their value is more than a text, so it is bound. */
const BOUND = ["number", "boolean", "rows"];

const aboutArg = (a: Arg) => [a.label, a.help, a.default !== undefined && a.default !== "" && `Default: \`${JSON.stringify(a.default)}\``].filter(Boolean).join("\n\n");
const aboutField = (f: Field) => [f.description, f.options?.map((o) => `\`${JSON.stringify(o)}\``).join(", "), f.example && `For example \`${f.example}\``].filter(Boolean).join("\n\n");
const optionsOf = (a?: Arg): Suggestion[] => (a?.options ?? []).map((o) => ({ label: o.value, kind: "value", detail: o.label, about: "" }));

/** Everything about one template of one theme. `file` is its path in the theme's folder. */
export class Template {
  readonly #reference: Reference;
  readonly #own: Own;
  readonly #self?: Component;
  /** The template this is, which can't print itself. */
  readonly #name?: string;
  readonly #fields: Field[];

  constructor(reference: Reference, own: Own, file: string) {
    this.#reference = reference;
    this.#own = own;
    this.#name = /^templates\/(.+?)(?:\.docx)?\.vue$/.exec(file)?.[1];
    const name = /^components\/(.+?)(?:\.docx)?\.vue$/.exec(file)?.[1];
    const builtin = reference.components.find((c) => c.name === name);
    this.#self = name && !builtin ? own.components.find((c) => c.name === name) : undefined;
    this.#fields = [
      ...(builtin?.reads ?? []),
      ...own.settings.map((a) => ({ path: `s.${a.key}`, type: a.kind, description: aboutArg(a), options: a.options?.map((o) => o.value) })),
      ...(this.#self?.args ?? []).flatMap((a) => ["props.", ""].map((at) => ({ path: `${at}${a.key}`, type: a.kind, description: aboutArg(a), options: a.options?.map((o) => o.value) }))),
      ...reference.data,
    ];
  }

  suggest(text: string, offset: number): Suggestions | undefined {
    const at = cursorAt(text, offset);
    if (!at) return undefined;
    if (at.in === "tag") return { from: at.from, list: this.#tags() };
    if (at.in === "attribute") return { from: at.from, list: this.#attributes(at.tag, at.has, text.slice(at.from, offset)) };
    if (at.in === "value") return { from: at.from, list: this.#values(at.tag, at.attribute) };
    const expression = text.slice(at.from, offset);
    const open = textAt(expression);
    if (open?.call === "t") return { from: at.from + open.from, list: this.#reference.words.map((w) => ({ label: w.name, kind: "word", detail: w.description, about: "" })) };
    const value = pathAt(expression);
    if (!value) return undefined;
    const names = namesBefore(text, offset);
    const list = this.#below(resolve(value.path, names));
    if (!value.path) {
      list.unshift(...[...names].map(([label, stands]): Suggestion => ({ label, kind: "field", detail: `one of ${stands.slice(0, -2)}`, about: "" })));
      list.push(...this.#reference.helpers.map((h): Suggestion => ({ label: h.name, kind: "function", detail: h.syntax, about: h.description, insert: h.syntax.includes(`${h.name}(`) ? `${h.name}($1)` : h.name })));
    }
    return { from: offset - value.word.length, list };
  }

  /** What the word at this place is, and where it starts and ends. */
  about(text: string, offset: number): { from: number; to: number; title: string; about: string } | undefined {
    const isPart = (c: string | undefined) => !!c && /[\w$:-]/.test(c);
    if (!isPart(text[offset]) && !isPart(text[offset - 1])) return undefined;
    // Up to the end of the word, so that the same rules find what it is.
    const expression = cursorAt(text, offset)?.in === "expression";
    let to = offset;
    while (expression ? /[\w$]/.test(text[to] ?? "") : isPart(text[to])) to++;
    const found = this.suggest(text, to);
    const word = found && text.slice(found.from, to);
    if (!found || !word) return undefined;
    const it = found.list.find((s) => s.label === word) ?? found.list.find((s) => s.label.replace(/^:/, "") === word.replace(/^:/, ""));
    return it && { from: found.from, to, title: it.detail ? `${it.label}: ${it.detail}` : it.label, about: it.about };
  }

  #component(tag: string): Component | undefined {
    return this.#reference.components.find((c) => c.name === tag) ?? this.#own.components.find((c) => `${PREFIX}${c.name}` === tag);
  }

  #tags(): Suggestion[] {
    // One with the name of a built-in component changes how that is drawn, and has no tag of its own.
    const own = this.#own.components.filter((c) => c !== this.#self && !this.#reference.components.some((b) => b.name === c.name));
    return [
      ...own.map((c): Suggestion => ({ label: `${PREFIX}${c.name}`, kind: "component", detail: "This theme's own", about: c.description || c.label })),
      ...this.#own.templates.filter((t) => t !== this.#name && !this.#reference.pages.some((p) => p.name === t)).map((p): Suggestion => ({ label: `${PREFIX}${p}`, kind: "tag", detail: `templates/${p}.vue`, about: "" })),
      ...this.#reference.tags.map((t): Suggestion => ({ label: t.name, kind: "tag", detail: "", about: t.description })),
      ...this.#reference.components.map((c): Suggestion => ({ label: c.name, kind: "component", detail: c.label, about: c.description })),
    ];
  }

  #attributes(tag: string, has: string[], typed: string): Suggestion[] {
    const there = new Set(has.map((h) => h.replace(/^:/, "")));
    const args = (this.#component(tag)?.args ?? []).map((a): Suggestion => {
      const label = BOUND.includes(a.kind) || typed.startsWith(":") ? `:${a.key}` : a.key;
      return { label, kind: "attribute", detail: a.options?.map((o) => o.value).join(" | ") ?? a.kind, about: aboutArg(a), insert: `${label}="$1"` };
    });
    const attributes = (this.#reference.tags.find((t) => t.name === tag)?.attributes ?? []).map((a): Suggestion => ({ label: a.name, kind: "attribute", detail: a.values?.join(" | ") ?? "", about: a.description ?? "", insert: `${a.name}="$1"` }));
    const directives = this.#reference.directives.map((d): Suggestion => ({ label: d.name, kind: "attribute", detail: "", about: d.description, insert: ["v-else", "data-flow"].includes(d.name) ? d.name : `${d.name}="$1"` }));
    return [...args, ...attributes, ...directives].filter((s) => !there.has(s.label.replace(/^:/, "")));
  }

  #values(tag: string, attribute: string): Suggestion[] {
    const values = this.#reference.tags.find((t) => t.name === tag)?.attributes.find((a) => a.name === attribute)?.values;
    if (values) return values.map((label) => ({ label, kind: "value", detail: "", about: "" }));
    return optionsOf(this.#component(tag)?.args.find((a) => a.key === attribute));
  }

  /** What there is directly below a path, or at the top. */
  #below(path: string): Suggestion[] {
    const start = path && `${path}.`;
    const out = new Map<string, Suggestion>();
    for (const f of this.#fields) {
      if (!f.path.startsWith(start)) continue;
      const [part = "", deeper] = f.path.slice(start.length).split(/\.(.*)/);
      const label = part.replace(/(?:\[\])+$/, "");
      if (!label) continue;
      const it: Suggestion = deeper === undefined && part === label ? { label, kind: "field", detail: f.type, about: aboutField(f) } : { label, kind: "field", detail: part === label ? "" : "list", about: "" };
      const known = out.get(label);
      if (!known || (!known.about && !known.detail)) out.set(label, it);
    }
    return [...out.values()];
  }
}
