import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Beside } from "../src/page.ts";
import type { Severity } from "../src/protocol.ts";
import { busy, button, choose, failed, field, make, pick, severityName, size } from "./dom.ts";
import { checkField, type Draft, languageName, leaveDraft, linesField, openDraft, problemList, problemsOf, publishBar, rows, spanField, textField } from "./draft.ts";

// What the page says and how it looks, with the page itself beside it.

const SECTIONS = [["look", "Look"], ["text", "Text"], ["response", "Response times"], ["policy", "Policy"], ["scope", "Scope"], ["form", "Form"]] as const;
type Section = (typeof SECTIONS)[number][0];
type Shows = "front" | "policy" | "report";
const SHOWS: Record<Section, Shows> = { look: "front", text: "front", response: "front", policy: "policy", scope: "policy", form: "report" };
const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];
const TYPEFACES = ["Schibsted Grotesk", "Inter", "IBM Plex Sans", "Source Sans 3", "Manrope", "Hanken Grotesk", "Source Serif 4", "Lora"];
const LANGUAGES = ["en", "nb", "nn", "sv", "da", "fi", "is", "de", "nl", "fr", "es", "it", "pt", "pl", "cs", "et", "lv", "lt", "uk", "tr", "ja", "ko", "zh"];

let section: Section = "look";
let wide = true;
let dark = false;

const part = (title: string, ...inside: (Node | string | false)[]) => make("fieldset", {}, make("legend", { textContent: title }), ...inside);

export async function readFile(file: File): Promise<string> {
  const url = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(new Error("This file can't be read."));
    r.readAsDataURL(file);
  });
  return url.slice(url.indexOf(",") + 1);
}
/** Opens the window for choosing a file. */
export function chooseFile(accept: string, use: (file: File) => Promise<void>): void {
  const input = make("input", { type: "file", accept });
  input.addEventListener("change", () => input.files?.[0] && void use(input.files[0]).catch(failed));
  input.click();
}
/** A name that the page takes. */
const nameOf = (file: File) => file.name.normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/^[.-]+/, "").slice(-100) || "file";

function look(d: Draft, redraw: () => void): (Node | false)[] {
  const pictures = d.state.files.filter((x) => x.type.startsWith("image/"));
  const logo = String(d.get(["look", "logo"]) ?? (pictures.some((x) => x.name === "logo.svg") ? "logo.svg" : ""));
  const add = async (file: File, use?: (name: string) => void) => {
    const name = nameOf(file);
    d.state.files = await flawtrail.call<Beside[]>("addFile", { name, data: await readFile(file) });
    use?.(name);
    d.changed();
    redraw();
  };
  const remove = async (name: string) => {
    d.state.files = await flawtrail.call<Beside[]>("removeFile", { name });
    if (d.get(["look", "logo"]) === name) d.set(["look", "logo"], undefined);
    d.changed();
    redraw();
  };
  const colour = String(d.get(["look", "colour"]) ?? "#6046d8");
  const well = make("input", { type: "color", value: colour, ariaLabel: "Colour, from a palette" });
  const hex = make("input", { type: "text", value: colour, maxLength: 7, spellcheck: false });
  well.addEventListener("input", () => ((hex.value = well.value), d.set(["look", "colour"], well.value)));
  hex.addEventListener("input", () => /^#[0-9a-f]{6}$/i.test(hex.value) && ((well.value = hex.value), d.set(["look", "colour"], hex.value.toLowerCase())));
  const colours = field("Colour", hex, "Buttons and links follow from it.");
  const both = make("div", { className: "colour" });
  hex.replaceWith(both);
  both.append(well, hex);
  const option = (label: string, key: string, usual: string, options: readonly (readonly [string, string])[], hint = "") => field(label, choose(options, String(d.get(["look", key]) ?? usual), (v) => d.set(["look", key], v === usual ? undefined : v)), hint);
  const others = d.state.files.filter((x) => x.name !== logo);
  return [
    textField(d, "Name of the company", ["name"], { plain: true, max: 120 }),
    make("div", { className: "field" }, make("span", { className: "label", textContent: "Logo" }), make("div", { className: "row" }, logo ? make("span", { textContent: logo }) : make("span", { className: "muted", textContent: "None" }), button(logo ? "Change" : "Choose", () => chooseFile("image/svg+xml,image/png,image/webp,image/jpeg", (x) => add(x, (name) => d.set(["look", "logo"], name))), "small"), !!logo && button("Remove", () => remove(logo).catch(failed), "small"))),
    !!logo && checkField(d, "Show the name beside the logo", ["look", "name beside logo"], true),
    colours,
    option("Bar at the top", "menu", "light", [["light", "Light"], ["colour", "In your colour"], ["dark", "Dark"]]),
    option("Corners", "corners", "standard", [["sharp", "Sharp"], ["standard", "Standard"], ["round", "Round"]]),
    option("Greys", "tone", "cool", [["cool", "Cool"], ["neutral", "Neutral"], ["warm", "Warm"], ["tinted", "Tinted with your colour"]]),
    option("Typeface", "typeface", "", [["", "Standard"], ...TYPEFACES.map((t) => [t, t] as const)]),
    checkField(d, "Dark mode", ["look", "dark"], true, "For visitors whose device is dark."),
    part(
      "Files",
      make("p", { className: "hint", textContent: "Pictures and fonts for your own style.css, which can change every detail. Scripts can't be used." }),
      others.length > 0 && make("ul", { className: "plain files" }, ...others.map((x) => make("li", {}, make("span", { textContent: x.name }), " ", make("small", { textContent: size(x.size) }), " ", button("Remove", () => remove(x.name).catch(failed), "small")))),
      button("Add a file", () => chooseFile(".svg,.png,.jpg,.jpeg,.webp,.avif,.css,.woff2", (x) => add(x)), "small"),
    ),
  ];
}

function text(d: Draft, redraw: () => void): (Node | false)[] {
  const all = d.languages;
  const more = LANGUAGES.filter((l) => !all.includes(l));
  const add = choose([["", "Add a language…"], ...more.map((l) => [l, languageName(l)] as const)], "", (l) => l && (d.speak([...all, l]), (d.language = l), redraw()));
  add.ariaLabel = "Add a language";
  return [
    part(
      "Languages",
      make("ul", { className: "plain files" }, ...all.map((l, i) => make("li", {}, make("span", { textContent: languageName(l) }), i ? "" : make("small", { textContent: all.length > 1 ? " for visitors with another language" : "" }), all.length > 1 && button("Remove", () => (d.speak(all.filter((x) => x !== l)), redraw()), "small")))),
      add,
      make("p", { className: "hint", textContent: "The page's own texts come in English and Norwegian. In other languages they are English." }),
    ),
    textField(d, "Heading", ["front", "title"], { max: 200, hint: "Leave it empty for the usual one." }),
    textField(d, "Text under it", ["front", "text"], { long: true, max: 600 }),
    textField(d, "Who replies", ["team"], { max: 80, placeholder: "security team" }),
    textField(d, "Reward", ["reward"], { long: true, max: 1000, hint: "Leave it empty, and the page says that you don't pay for reports." }),
    part(
      "What you promise besides response times",
      rows(d, ["commitments"], { add: "Add a promise", remove: "Remove", most: 6 }, () => ({}), (at) => [textField(d, "Title", [...at, "title"], { max: 120 }), textField(d, "Text", [...at, "text"], { long: true, max: 600 })]),
    ),
    part("Contact", textField(d, "Email", ["contact", "email"], { plain: true, type: "email", max: 200, hint: "Only for what can't go through the form." }), textField(d, "Phone", ["contact", "phone"], { plain: true, max: 60, hint: "For emergencies while the page is closed." })),
    textField(d, "Report numbers begin with", ["reference"], { plain: true, max: 8, placeholder: "VR", hint: "Up to 8 capital letters. VR makes VR-2027-001." }),
  ];
}

function response(d: Draft, redraw: () => void): (Node | false)[] {
  const each = typeof d.get(["response", "first"]) === "object";
  const same = pick("First response", [["all", "The same for all"], ["each", "By severity"]], each ? "each" : "all", (v) => {
    const now = d.get(["response", "first"]);
    if (v === "each") d.set(["response", "first"], Object.fromEntries(SEVERITIES.map((s) => [s, typeof now === "string" ? now : "3 working days"])));
    else d.set(["response", "first"], (now as Partial<Record<Severity, string>>)?.low);
    redraw();
  });
  return [
    make("p", { className: "hint", textContent: "What you fill in here is on the page, and Letterbox reminds you in time. Leave out what you can't promise." }),
    part("First response", same, ...(each ? SEVERITIES.map((s) => spanField(d, severityName(s), ["response", "first", s])) : [spanField(d, "Within", ["response", "first"])])),
    spanField(d, "After that, a reply at least every", ["response", "updates"]),
    part("Fixed within", ...SEVERITIES.map((s) => spanField(d, severityName(s), ["response", "fixed", s]))),
    linesField(d, "Days off", ["holidays"], { plain: true, hint: "They don't count as working days. 12-25 is every year, 2027-03-26 is once. One on each line." }),
    textField(d, "Time zone", ["time zone"], { plain: true, max: 60, placeholder: "UTC", hint: "Such as Europe/Oslo." }),
  ];
}

const policy = (d: Draft): (Node | false)[] => [
  linesField(d, "Allowed", ["policy", "allowed"]),
  linesField(d, "Not allowed", ["policy", "not allowed"]),
  linesField(d, "Not accepted", ["policy", "not accepted"], { hint: "What people often report and you don't want, such as missing headers. One on each line." }),
  textField(d, "Safe harbour", ["policy", "safe harbour"], { long: true, hint: "What you promise people who follow the policy. Have a lawyer read it." }),
  spanField(d, "People wait this long before they publish", ["policy", "disclosure"]),
  textField(d, "Policy last changed", ["policy", "updated"], { plain: true, type: "date" }),
];
const scope = (d: Draft): (Node | false)[] => [
  make("p", { className: "hint", textContent: "What people may test. A report about something that isn't here can still be sent." }),
  rows(d, ["scope"], { add: "Add to the scope", remove: "Remove", most: 100 }, () => ({}), (at) => [
    textField(d, "What", [...at, "asset"], { max: 300, placeholder: "www.example.com" }),
    textField(d, "Note", [...at, "note"], { max: 600 }),
    checkField(d, "In scope", [...at, "in scope"], true),
  ]),
];
function form(d: Draft): (Node | false)[] {
  const ways = [["level", "A level", "Critical, high, medium or low."], ["cvss 4.0", "CVSS 4.0", ""], ["cvss 3.1", "CVSS 3.1", ""]] as const;
  const now = new Set((d.get(["form", "severity"]) as string[] | undefined) ?? ways.map(([w]) => w));
  // A question can be only its text, or have more around it.
  const all = (d.get(["form", "questions"]) as unknown[] | undefined) ?? [];
  if (all.some((q) => !q || typeof q !== "object" || !("question" in q))) d.page = { ...d.page, form: { ...(d.page.form as object), questions: all.map((q) => (q && typeof q === "object" && "question" in q ? q : { question: q })) } };
  const max = make("input", { type: "number", min: "1", max: "200", value: String(d.get(["form", "max size"]) ?? 25) });
  max.addEventListener("input", () => d.set(["form", "max size"], Number(max.value) === 25 ? undefined : Number(max.value)));
  return [
    part(
      "People can rate the severity with",
      ...ways.map(([way, label, hint]) => {
        const input = make("input", { type: "checkbox", checked: now.has(way) });
        input.addEventListener("change", () => {
          input.checked ? now.add(way) : now.delete(way);
          // With none, nobody is asked. An empty list has to stay in the file for that.
          d.page = { ...d.page, form: { ...(d.page.form as object), severity: ways.map(([w]) => w).filter((w) => now.has(w)) } };
          d.changed();
        });
        return make("label", { className: "check" }, input, make("span", {}, label, !!hint && make("small", { textContent: hint })));
      }),
    ),
    part("Your own questions", rows(d, ["form", "questions"], { add: "Add a question", remove: "Remove", most: 10 }, () => ({}), (at) => [
      textField(d, "Question", [...at, "question"], { max: 300 }),
      textField(d, "Help", [...at, "help"], { max: 600 }),
      linesField(d, "Answers to choose from", [...at, "options"], { rows: 2, hint: "2 to 6, one on each line. Leave it empty, and people write their own." }),
    ])),
    checkField(d, "People can leave an email address", ["form", "email"], false, "The page doesn't send emails. You have to write to them yourself when you reply."),
    field("Largest report, in MB", max, "With its files."),
  ];
}

export async function drawPage(root: HTMLElement, stale: () => boolean, reload: () => void): Promise<void> {
  const d = await openDraft();
  if (stale()) return;
  if (!d.state.page) return void root.append(make("div", { className: "card pad" }, make("h2", { textContent: "There is no page yet" }), make("p", { className: "muted", textContent: "Make it under Setup. You see it here before anybody else does." }), button("Go to Setup", () => flawtrail.go("setup"), "primary")));

  const frame = make("iframe", { title: "Preview of the page" });
  // It has the page's look and nothing of ours: no scripts, no address, no way out.
  frame.setAttribute("sandbox", "");
  const wrong = make("div");
  const view = make("div", { className: "view" }, frame);
  let shows: Shows = SHOWS[section];
  let last = "";
  let turn = 0;
  const paint = () => {
    view.classList.toggle("phone", !wide);
    // The page follows the visitor's device. Here it follows the button.
    frame.style.colorScheme = dark ? "dark" : "light";
    // Its links would lead to the page around it, so they are only to look at.
    frame.srcdoc = last.replace(/<base [^>]*>/, "").replaceAll("<a ", "<a inert ").replace(/(<html[^>]* class="[^"]*?)\bsk-system\b/, (_, before: string) => before + (dark ? "dark" : "light"));
  };
  const preview = async () => {
    const mine = ++turn;
    view.ariaBusy = "true";
    try {
      const html = await flawtrail.call<string>("preview", { page: shows, language: d.language });
      if (mine !== turn) return;
      last = html;
      wrong.replaceChildren();
      paint();
    } catch (e) {
      if (mine === turn) wrong.replaceChildren(d.state.found ? problemList("The page can't be shown like this.", problemsOf(e)) : problemList("The preview comes from the page's server, which doesn't answer right now.", problemsOf(e)));
    }
    if (mine === turn) view.ariaBusy = "false";
  };

  const bar = publishBar(d, reload);
  const drawn = d.saved;
  d.saved = () => (drawn(), void preview());

  const inside = make("div", { className: "stack" });
  const choice = make("div", { className: "sections", role: "group", ariaLabel: "Parts of the page" });
  const tongue = make("div");
  const page = make("div");
  const draw = () => {
    choice.replaceChildren(...SECTIONS.map(([to, label]) => {
      const b = button(label, () => {
        section = to;
        const other = shows !== SHOWS[to];
        shows = SHOWS[to];
        draw();
        if (other) void preview();
      });
      b.ariaPressed = String(to === section);
      return b;
    }));
    tongue.replaceChildren(...(d.languages.length > 1 ? [pick("Language you write in", d.languages.map((l) => [l, languageName(l)] as const), d.language, (l) => ((d.language = l), draw(), void preview()))] : []));
    page.replaceChildren(pick<Shows>("Which page", [["front", "Front page"], ["policy", "Policy"], ["report", "Form"]], shows, (v) => ((shows = v), void preview())));
    const parts = { look, text, response, policy, scope, form }[section];
    inside.replaceChildren(...parts(d, draw).filter((x) => !!x));
  };
  draw();
  root.append(
    bar,
    make("div", { className: "editor" }, make("div", { className: "stack" }, choice, tongue, inside), make("div", { className: "preview" }, make("div", { className: "row" }, page, pick("Width", [["wide", "Computer"], ["phone", "Phone"]], wide ? "wide" : "phone", (v) => ((wide = v === "wide"), paint())), pick("Colours", [["light", "Light"], ["dark", "Dark"]], dark ? "dark" : "light", (v) => ((dark = v === "dark"), paint()))), wrong, view, make("p", { className: "hint", textContent: "The page's server draws this preview, so it gets your draft each time you change it." }))),
  );
  void preview();
}

/** For a file that somebody has already, and for taking it along. */
export function transfers(state: { found: boolean; page: unknown }, reload: () => void): HTMLElement {
  const take = button("Use what is published", () => busy(take, "Fetching…", async () => {
    await leaveDraft();
    const { found } = await flawtrail.call<{ found: "nothing" | "draft" | "published" }>("takePublished");
    flawtrail.toast({ nothing: "Nothing is published yet.", draft: "Imported as a draft, because it was published with the command line tool. Look through it, and publish it from here.", published: "The page is as it was published last." }[found], found === "nothing" ? "error" : "success");
    if (found === "draft") flawtrail.go("page");
    else if (found === "published") reload();
  }), "small");
  const read = button("Import page.yaml", () => chooseFile(".yaml,.yml,.json", (file) => busy(read, "Reading…", async () => {
    await leaveDraft();
    await flawtrail.call("readYaml", { yaml: await file.text() });
    flawtrail.toast("Imported. Nothing is published yet.");
    flawtrail.go("page");
  })), "small");
  // JSON is YAML too, so the command line tool and Git can take it from here.
  const save = button("Download page.yaml", () => flawtrail.download("page.yaml", `${JSON.stringify(state.page, null, 2)}\n`), "small");
  return make("div", { className: "buttons start" }, state.found && read, state.found && take, !!state.page && save);
}
