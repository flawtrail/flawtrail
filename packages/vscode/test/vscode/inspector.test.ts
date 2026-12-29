import { spawn } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { Frame } from "playwright-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Code, mossgate, shipped, workspace, type Options } from "./vscode";

let code: Code | undefined;
let folder = "";
const open = async (themes: Record<string, string>, options?: Options): Promise<void> => {
  folder = workspace("work", themes);
  code = await Code.open(folder, options);
};
afterEach(async () => {
  await code?.close();
  code = undefined;
  rmSync(dirname(folder), { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});
const soon = <T>(look: () => T | Promise<T>, timeout = 20_000) => vi.waitFor(look, { timeout, interval: 250 });

/** Opens the preview of a theme, turns Inspect on, and gives its page. */
async function inspect(theme: string, nth = 0): Promise<Frame> {
  await toCode();
  await code!.openFile(`${theme}/theme.json`);
  await code!.run("Flawtrail: Open Preview");
  const frame = await soon(() => {
    const found = code!.previews();
    expect(found).toHaveLength(nth + 1);
    return found[nth]!;
  });
  await frame.locator(".sk-paged > .sk-page:nth-child(4)").waitFor();
  await code!.press(frame.getByRole("button", { name: "Inspect" }));
  await panel();
  return frame;
}
const panel = (): Promise<Frame> => soon(async () => {
  const frame = await code!.inspector();
  expect(frame).toBeDefined();
  return frame!;
});
const says = (text: string | RegExp) => soon(async () => expect((await (await panel()).locator("main").innerText()).replace(/\s+/g, " ")).toMatch(text));
/** The lines that are marked, by their text. */
const marked = () => code!.page.locator(".monaco-editor .view-overlays .cdr[class*='ced-']").evaluateAll((marks: any[]) =>
  marks.map((mark) => {
    const lines: any[] = Array.from(mark.closest(".monaco-editor").querySelectorAll(".view-line"));
    return lines.find((l) => Math.abs(l.getBoundingClientRect().top - mark.getBoundingClientRect().top) < 3)?.textContent.replace(/\u00a0/g, " ").trim() as string;
  }),
);
/** Out of the preview, which keeps the keys for itself. */
const toCode = async () => {
  const tab = code!.page.locator(".tab:not([aria-label^='Preview:'])").first();
  if (await tab.count()) await code!.press(tab);
};
const cursorLine = async () => /Ln (\d+)/.exec(await code!.page.locator("#status\\.editor\\.selection").innerText())?.[1];
const active = () => code!.page.locator(".editor-group-container.active .tab.active").getAttribute("data-resource-name");
const line = async (text: string) => code!.press(code!.page.locator(".monaco-editor .view-line", { hasText: text }).first());

describe("the inspector", () => {
  it("shows what is pressed on a page: its line beside it, and all about it below", async () => {
    await open({ mossgate });
    const frame = await inspect("mossgate");
    await code!.pressOnPage(frame, ".mo-bar span");
    await says(/severity-summary .*\.mo-bar span span 1 of 5 components\/severity-summary\.vue:3:5 Open source .*Size 30 × 5\.2 mm .*Pagination Fits on page 3/);
    await soon(async () => expect(await marked()).toEqual(["<span>{{ f.label }}</span>"]));
    // Beside the code that was open, and the keyboard is still in the preview.
    expect(await code!.page.locator(".editor-group-container").count()).toBe(2);
    expect(await frame.evaluate("document.hasFocus()")).toBe(true);
    // There is no second inspector in the preview.
    expect(await frame.locator("#kit-inspector").count()).toBe(0);

    const below = await panel();
    await code!.press(below.getByRole("button", { name: "Next one" }));
    await says(/2 of 5/);
    expect(await frame.locator(".kit-outline[data-kind=selected]").count()).toBe(1);
    await code!.press(below.getByRole("tab", { name: "Data" }));
    await says(/Loops around it 2 of 5/);
    await code!.press(below.getByRole("tab", { name: "Styles" }));
    await says(/Inherited from \.mo-bar \.mo-bar font-size: 9\.5pt; components\/severity-summary\.vue:10:1/);

    await code!.press(below.getByRole("button", { name: "Open source" }).first());
    await soon(async () => expect([await cursorLine(), await active()]).toEqual(["3", "severity-summary.vue"]));
    // Coming there selects nothing else.
    await code!.page.waitForTimeout(600);
    await says(/2 of 5/);

    // With Esc the selection goes, and then the inspector, and nothing stays marked.
    await code!.press(below.getByRole("tab", { name: "Styles" }));
    await code!.page.keyboard.press("Escape");
    await says(/Press something on a page/);
    await soon(async () => expect(await marked()).toEqual([]));
    await code!.page.keyboard.press("Escape");
    await says(/See where something on a page comes from/);
    expect(await frame.locator("[data-inspecting]").count()).toBe(0);
    await code!.press(below.getByRole("button", { name: "Inspect" }));
    await soon(async () => expect(await frame.locator("[data-inspecting]").count()).toBe(1));
  });

  it("selects on the pages what the line of the cursor draws, and follows a save", async () => {
    await open({ mossgate });
    const frame = await inspect("mossgate");
    const file = join(folder, "mossgate/components/severity-summary.vue");
    await toCode();
    await code!.openFile("mossgate/components/severity-summary.vue");
    await line("f.count");
    await says(/ strong 1 of 5 components\/severity-summary\.vue:5:5/);
    // Another turn of the same line stays when the cursor moves on it, and the code doesn't move.
    await code!.press((await panel()).getByRole("button", { name: "Previous one" }));
    await says(/5 of 5/);
    await line("f.count");
    await code!.page.keyboard.press("End");
    await code!.page.waitForTimeout(600);
    await says(/5 of 5/);
    // Inside a tag, and in the CSS, which draws nothing by itself.
    await line("</div>");
    await says(/\.mo-bar 1 of 5 components\/severity-summary\.vue:2:3/);
    await line(".mo-bar strong");
    await code!.page.waitForTimeout(600);
    await says(/\.mo-bar 1 of 5/);

    const right = readFileSync(file, "utf8");
    writeFileSync(file, right.replace("<div v-for", "<b>New</b>\n  <div v-for"));
    await says(/components\/severity-summary\.vue:3:3/);
    await soon(async () => expect(await marked()).toEqual([expect.stringContaining("<div v-for")]));
    writeFileSync(file, "<p>Nothing</p>\n");
    await says(/\.mo-bar isn't in the report any more/);
    await soon(async () => expect(await marked()).toEqual([]));
    expect(await frame.locator(".kit-outline").count()).toBe(0);
  });

  it("keeps two previews apart, and leaves nothing marked when one closes", async () => {
    await open({ fernlight: shipped("fathom"), mossgate });
    const first = await inspect("mossgate");
    await code!.pressOnPage(first, ".mo-bar span");
    await soon(async () => expect(await marked()).toEqual(["<span>{{ f.label }}</span>"]));
    const second = await inspect("fernlight", 1);
    await says(/Press something on a page/);
    await code!.pressOnPage(second, "h1");
    await says(/templates\/|Flawtrail draws this itself/);
    // The other one still has its own.
    expect(await first.locator(".kit-outline[data-kind=selected] b").innerText()).toBe("span");
    const tab = code!.page.locator('.tab[aria-label^="Preview: Mossgate"]');
    await code!.press(tab);
    await code!.press(tab.locator('[aria-label^="Close"]'));
    await soon(() => expect(code!.previews()).toHaveLength(1));
    await toCode();
    await code!.openFile("mossgate/components/severity-summary.vue");
    await code!.page.waitForTimeout(500);
    expect(await marked()).toEqual([]);
    await line("f.label");
    await code!.page.waitForTimeout(600);
    await says(/templates\/|Flawtrail draws this itself/);
  });

  it("hears nobody but the page of the preview, and that only when it says something right", async () => {
    await open({ mossgate });
    const frame = await inspect("mossgate");
    await code!.pressOnPage(frame, ".mo-bar span");
    await says(/1 of 5/);
    // The page has no way around its channel, and somebody in it can't open another one.
    await frame.evaluate(`{
      for (const to of [parent, parent.parent, top]) for (const m of [{ say: "clear" }, { say: "inspect", on: false }, { say: "line", file: "components/key-figure.vue", line: 1 }]) to.postMessage(m, "*");
      const { port1, port2 } = new MessageChannel();
      postMessage({ say: "hello", session: /session=(\\w+)/.exec(location.hash)[1] }, "*", [port2]);
      port1.postMessage({ say: "clear" });
    }`);
    // What the panel gets that isn't whole is nothing to it either.
    await (await panel()).evaluate(`{
      postMessage({ say: "show", name: "x", state: { say: "state", inspecting: true, selected: null, gone: null } }, "*");
      postMessage({ say: "show", name: 1 }, "*");
    }`);
    await code!.page.waitForTimeout(600);
    await says(/span 1 of 5/);
  });

  it("lets an agent beside VS Code see what is selected", async () => {
    await open({ mossgate });
    const agent = spawn(process.execPath, [fileURLToPath(new URL("../../dist/extension/kit/cli.js", import.meta.url)), "mcp", join(folder, "mossgate")]);
    const answers = createInterface({ input: agent.stdout })[Symbol.asyncIterator]();
    const ask = async (): Promise<string> => {
      agent.stdin.write('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"inspect_selection"}}\n');
      return (JSON.parse((await answers.next()).value as string) as { result: { content: { text: string }[] } }).result.content[0]!.text;
    };
    expect(await ask()).toContain("No preview of this theme is open");
    const frame = await inspect("mossgate");
    expect(await ask()).toContain("nothing is selected");
    await code!.pressOnPage(frame, ".mo-bar strong");
    await says(/strong 1 of 5/);
    expect(JSON.parse(await ask())).toMatchObject({ where: "VS Code", selected: { name: "strong", written_at: "components/severity-summary.vue:5:5", page: 3, of_this_line: "1 of 5" } });
    agent.stdin.end();
    expect(await new Promise((done) => agent.once("exit", done))).toBe(0);
  });

  it("works in a folder that nobody trusts, when somebody opens the preview", async () => {
    await open({ mossgate }, { trusted: false });
    const frame = await inspect("mossgate");
    await code!.pressOnPage(frame, ".mo-bar span");
    await says(/components\/severity-summary\.vue:3:5/);
    await soon(async () => expect(await marked()).toEqual(["<span>{{ f.label }}</span>"]));
  });
});
