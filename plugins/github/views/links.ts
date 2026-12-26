import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Excerpt } from "../src/links.ts";
import type { Screen, Shown } from "../src/server.ts";

// The links of one finding. Everything comes from GitHub or from people, so it
// only ever goes in as text.

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);

function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}
function button(text: string, label: string, press: (b: HTMLButtonElement) => void, className = ""): HTMLButtonElement {
  const b = make("button", { textContent: text, className });
  if (label) b.ariaLabel = label;
  b.addEventListener("click", () => press(b));
  return b;
}

function fail(message: string) {
  $("error").textContent = message;
  $("error").hidden = !message;
}
/** Runs it with the button switched off, and says what went wrong. */
async function busy(b: HTMLButtonElement, work: () => Promise<void>) {
  fail("");
  b.disabled = true;
  try {
    await work();
  } catch (e) {
    fail((e as Error).message);
  }
  b.disabled = false;
}

const STATES = { open: "Open", draft: "Draft", merged: "Merged", closed: "Closed" };
/** What is open stays open when the list is drawn again. */
const open = new Map<string, HTMLElement>();

function codeOf({ from, lines, more }: Excerpt, { title }: Shown, ownersSee: boolean): HTMLElement {
  const list = make("ol");
  lines.forEach((text, i) => {
    const number = make("span", { className: "number", ariaHidden: "true" });
    number.dataset.number = String(from + i);
    list.append(make("li", {}, number, make("span", { className: "text", textContent: text || " " })));
  });
  const box = make("div", { className: "code", tabIndex: 0, role: "region", ariaLabel: `The code of ${title}` }, list);
  const said = [more > 0 && `${more} more ${more === 1 ? "line" : "lines"} on GitHub.`, !ownersSee && "Only the test team sees code here. System owners see the link."].filter(Boolean).join(" ");
  return make("div", {}, box, ...(said ? [make("p", { className: "muted detail", textContent: said })] : []));
}

function item(link: Shown, screen: Screen): HTMLLIElement {
  const place = make("div");
  const shown = open.get(link.key);
  if (shown) place.append(shown);
  const does = make("div", { className: "row does" });
  if (link.code) {
    const toggle = button(shown ? "Hide code" : "Show code", "", (b) => {
      if (open.delete(link.key)) {
        place.replaceChildren();
        b.textContent = "Show code";
        b.ariaExpanded = "false";
        return;
      }
      void busy(b, async () => {
        const code = codeOf(await flawtrail.call<Excerpt>("code", { key: link.key }), link, screen.ownersSee);
        open.set(link.key, code);
        place.replaceChildren(code);
        b.textContent = "Hide code";
        b.ariaExpanded = "true";
      });
    });
    toggle.ariaExpanded = String(!!shown);
    does.append(toggle);
  }
  does.append(button("Copy link", `Copy the link to ${link.title}`, () => void flawtrail.copy(link.url)));
  if (link.removable) does.append(button("Remove", `Remove ${link.title}`, (b) => void busy(b, async () => draw(await flawtrail.call<Screen>("remove", { key: link.key })))));
  return make(
    "li",
    {},
    make("div", { className: "head" }, button(link.title, "", () => flawtrail.open(link.url), link.kind === "code" ? "name file" : "name"), ...(link.state ? [make("span", { className: `state ${link.state}`, textContent: STATES[link.state] })] : [])),
    make("p", { className: "muted detail", textContent: link.detail }),
    place,
    does,
  );
}

function draw(screen: Screen) {
  $("links").replaceChildren(...(screen.links.length ? screen.links.map((l) => item(l, screen)) : [make("li", { className: "muted", textContent: "No code or pull request is linked." })]));
  $("add").hidden = !screen.mayLink;
  $("pick").hidden = !screen.mayBrowse;
  fail(screen.problem);
}

$("link").addEventListener("click", () =>
  busy($<HTMLButtonElement>("link"), async () => {
    const address = input("address").value.trim();
    if (!address) return input("address").focus();
    draw(await flawtrail.call<Screen>("add", { address }));
    input("address").value = "";
  }),
);

// ── Choosing a file ──

const options = (names: string[]) => names.map((value) => make("option", { value, textContent: value }));
const browse = (o: { repository?: string; branch?: string; folder?: string }) => flawtrail.call<string[]>("browse", o);

async function branches() {
  const names = await browse({ repository: input("repository").value });
  $("branches").replaceChildren(...options(names));
  // The first is the default branch.
  input("branch").value = names[0] ?? "";
  await paths(true);
}
let listed = "";
/** The names in the folder that is typed so far. */
async function paths(again = false) {
  const folder = input("path").value.replace(/[^/]*$/, "");
  const at = [input("repository").value, input("branch").value, folder];
  if (!at[0] || !at[1] || (!again && listed === at.join("\n"))) return;
  listed = at.join("\n");
  const names = await browse({ repository: at[0], branch: at[1], folder });
  if (listed === at.join("\n")) $("paths").replaceChildren(...options(names));
}
const quietly = (work: Promise<void>) => work.catch((e: Error) => fail(e.message));

$("pick").addEventListener("toggle", () => {
  if ($("repository").children.length) return;
  void quietly(
    (async () => {
      const names = await browse({});
      if (!names.length) return fail("The settings have no repository for this finding.");
      $("repository").replaceChildren(...options(names));
      await branches();
    })(),
  );
});
$("repository").addEventListener("change", () => {
  input("path").value = "";
  void quietly(branches());
});
$("branch").addEventListener("change", () => void quietly(paths()));
$("path").addEventListener("input", () => void quietly(paths()));
$("choose").addEventListener("click", () =>
  busy($<HTMLButtonElement>("choose"), async () => {
    const [repository, branch, path, lines] = ["repository", "branch", "path", "lines"].map((id) => input(id).value);
    draw(await flawtrail.call<Screen>("add", { repository, branch, path, lines }));
    for (const id of ["path", "lines"]) input(id).value = "";
  }),
);
// There is no form, so Enter presses the button that belongs to a field.
for (const [ids, b] of [[["address"], "link"], [["branch", "path", "lines"], "choose"]] as const) for (const id of ids) $(id).addEventListener("keydown", (e) => e.key === "Enter" && $(b).click());

await flawtrail.ready;
try {
  const screen = await flawtrail.call<Screen>("links");
  draw(screen);
  // One piece of code is what people came for.
  if (screen.links.filter((l) => l.code).length === 1) $("links").querySelector<HTMLButtonElement>("[aria-expanded]")?.click();
} catch (e) {
  $("links").replaceChildren();
  fail((e as Error).message);
}
