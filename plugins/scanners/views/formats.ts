import { decodeText } from "@flawtrail/plugin-kit";
import { flawtrail } from "@flawtrail/plugin-kit/view";
import { readExample } from "../src/formats/example.ts";
import { FILE_ENDING, type Format, fromFile, idFor, inFile, plain, toFile } from "../src/formats/format.ts";
import type { Kept } from "../src/formats/server.ts";
import { plural } from "../src/issues.ts";
import { $, busy, button, fail, make, tick } from "./parts/dom.ts";
import { type Draft, fromExample, fromFormat, withExample } from "./parts/draft.ts";
import { editor } from "./parts/editor.ts";

// The list of formats, and the way into the form: an example, or a format that
// somebody shared. A file is only read here, in the browser, and never sent.

/** Enough to see what is in a file. The import reads all of it. */
const MOST = 5_000_000;
let kept: Kept[] = [];
/** What is open in the form, for when another example is chosen. */
let open: { draft: Draft; note?: string } | null = null;

const content = $("content");
const file = $<HTMLInputElement>("file");
const choose = () => file.click();

// ── Files ──

async function read(f: File) {
  const bytes = new Uint8Array(await f.slice(0, MOST).arrayBuffer());
  if ((bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) throw new Error("This is an Excel workbook or a ZIP. Open it, save it as “CSV UTF-8”, and choose that file.");
  const whole = f.size <= MOST;
  const all = decodeText(bytes);
  if (/^\s*\{/.test(all) && !open) {
    const format = fromFile(all);
    return edit({ draft: fromFormat(null, format), note: "This format is from a file. Look through it before you save it." });
  }
  // Without the last row, which is only there in part.
  const text = whole ? all : all.slice(0, all.lastIndexOf("\n"));
  const table = readExample(text);
  if (open) withExample(open.draft, f.name, text, table, whole);
  edit(open ?? { draft: fromExample(f.name, text, table, whole) });
}
const take = async (f: File | undefined) => {
  if (!f) return;
  // The list would come over the form of somebody who is faster than it.
  await started;
  fail();
  await read(f).catch(fail);
};
file.addEventListener("change", () => void take(file.files?.[0]).then(() => (file.value = "")));
for (const type of ["dragover", "dragleave", "drop"] as const)
  addEventListener(type, (e) => {
    e.preventDefault();
    document.documentElement.classList.toggle("dropping", type === "dragover");
    if (type === "drop") void take(e.dataTransfer?.files[0]);
  });

// ── The form ──

function edit(o: { draft: Draft; note?: string }) {
  open = o;
  editor(content, o.draft, {
    note: o.note,
    example: choose,
    back: () => void list().then(toTop),
    async save(format, id) {
      await flawtrail.call("saveFormat", { id, format });
      flawtrail.changed();
      flawtrail.toast(`Saved. Files with these columns are now imported as “${format.label}”.`);
      await list();
      toTop();
    },
  });
  toTop();
}

const toTop = () => scrollTo(0, 0);

// ── The list ──

/** Formats that are on and have the same columns: nobody but the person who imports can tell their files apart. */
function alike(): string[] {
  const by = new Map<string, string[]>();
  for (const { format } of kept.filter((k) => !k.format.off)) {
    const key = format.columns.map(plain).sort().join("\n");
    by.set(key, [...(by.get(key) ?? []), `“${format.label}”`]);
  }
  return [...by.values()].filter((l) => l.length > 1).map((l) => `${new Intl.ListFormat("en-GB").format(l)} have the same columns, so people have to choose one of them at every import. Turn off ${l.length > 2 ? "those" : "the one"} you don't need.`);
}

/** "Brinefox (2)": a name that isn't taken. */
function free(label: string): string {
  const taken = new Set(kept.map((k) => plain(k.format.label)));
  for (let n = 2; ; n++) {
    const name = `${label.slice(0, 54)} (${n})`;
    if (!taken.has(plain(name))) return name;
  }
}

function entry({ id, format }: Kept): HTMLElement {
  const columns = inFile(format.columns);
  const act = (text: string, press: (b: HTMLButtonElement) => unknown) => {
    const b: HTMLButtonElement = button(text, () => press(b), { className: "small", ariaLabel: `${text}: ${format.label}` });
    return b;
  };
  const sure = make("div", { className: "row sure", hidden: true });
  const buttons = make(
    "div",
    { className: "row" },
    tick("checkbox", "On", !format.off, (on) => void flawtrail.call("switchFormat", { id, off: !on }).then(changed, (e: Error) => list().then(() => fail(e)))),
    act("Edit", () => edit({ draft: fromFormat(id, format) })),
    act("Copy", () => edit({ draft: fromFormat(null, { ...format, label: free(format.label), off: false }), note: `This is a copy of “${format.label}”. Nothing is saved yet.` })),
    act("Save as a file", () => flawtrail.download(`${idFor(format.label, [])}${FILE_ENDING}`, toFile(format)).catch(fail)),
    act("Delete", () => {
      sure.hidden = false;
      sure.querySelector("button")!.focus();
    }),
  );
  const yes: HTMLButtonElement = button("Delete the format", () => busy(yes, () => flawtrail.call("deleteFormat", { id }).then(changed)), { className: "small danger" });
  sure.append(make("span", { textContent: "Files like these aren't recognised any more. Findings that were imported stay." }), yes, button("Keep it", () => void (sure.hidden = true), { className: "small" }));
  return make("li", { className: format.off ? "off" : "" }, make("div", {}, make("b", { textContent: format.label }), make("p", { textContent: `${plural(columns.length, "column")}: ${columns.slice(0, 8).join(", ")}${columns.length > 8 ? " and more" : ""}` })), buttons, sure);
}

async function changed() {
  flawtrail.changed();
  await list();
}

const drop = (title: string) =>
  make("div", { className: "drop" }, make("p", {}, make("strong", { textContent: title })), make("p", { className: "muted", textContent: "A CSV file from the tool, or from Excel, with some results in it. It stays in your browser. You can also choose a format that somebody saved as a file." }), button("Choose a file", choose, { className: "primary" }));

async function list() {
  open = null;
  fail();
  kept = await flawtrail.call<Kept[]>("listFormats");
  content.replaceChildren(
    ...(kept.length ? [make("ul", { className: "card list", ariaLabel: "Formats" }, ...kept.map(entry))] : []),
    ...alike().map((n) => make("p", { className: "problem", textContent: n })),
    drop(kept.length ? "Add another format" : "Start with an example"),
    ...(kept.length ? [] : [make("ol", { className: "steps" }, ...["Choose a file that the tool made.", "Check which column is the title, the severity and so on. You see the findings that come out while you do.", "Save it. From then on, everybody can import files like it into triage."].map((textContent) => make("li", { textContent })))]),
  );
}

const started = flawtrail.ready.then(list).catch((e: Error) => {
  content.replaceChildren();
  fail(e);
});
await started;
content.ariaBusy = "false";
