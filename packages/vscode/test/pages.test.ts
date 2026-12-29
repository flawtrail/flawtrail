import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ownOf } from "../src/own";
import { inspectorPage, previewPage, sheetsPage, waitingPage } from "../src/pages";
// @ts-expect-error A script of the repository.
import { onGitHub } from "../../../scripts/on-github.mjs";
// @ts-expect-error A script of this package.
import { forInstalling, writeVsix } from "../vsix.mjs";

let folder = "";
beforeAll(() => (folder = mkdtempSync(join(tmpdir(), "flawtrail vscode æøå "))));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const write = (file: string, content: string) => {
  mkdirSync(join(folder, file, ".."), { recursive: true });
  writeFileSync(join(folder, file), content);
};
const source = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as Record<string, string>;

describe("the pages in a panel", () => {
  const rules = (page: string) => /Content-Security-Policy" content="([^"]+)"/.exec(page)![1]!;
  it("let the preview frame the kit's own address, and nothing else", () => {
    const page = previewPage("Mossgate", "http://127.0.0.1:50123/?key=abc", "0123456789abcdef0123456789abcdef");
    expect(rules(page)).toMatch(/^default-src 'none'; style-src 'nonce-\w{32}'; frame-src http:\/\/127\.0\.0\.1:50123; script-src 'nonce-\w{32}'$/);
    expect(page).not.toContain("allow-top-navigation");
    // One end of a channel goes to the frame and nowhere else, and only the extension is heard here.
    expect(page.match(/postMessage\([^;]*/g)).toEqual(["postMessage(e.data)", 'postMessage({ say: "hello", session: "0123456789abcdef0123456789abcdef" }, "http://127.0.0.1:50123", [port2])', "postMessage(e.data))"]);
    expect(page.match(/addEventListener\("message".*/g)).toEqual(['addEventListener("message", (e) => e.origin === origin && port?.postMessage(e.data));']);
  });
  it("take no HTML from a name or an address", () => {
    const evil = '"><script>alert(1)</script>';
    for (const page of [waitingPage(evil), previewPage(evil, `http://127.0.0.1:1/?key=</script><script>`, "0"), inspectorPage("x", evil, evil), sheetsPage(evil, "vscode-resource:", [{ title: evil, src: evil }])]) expect(page.match(/<script/g)?.length ?? 0).toBe(/<iframe|id="app"/.test(page) ? 1 : 0);
    expect(rules(sheetsPage("x", "https://*.vscode-cdn.net", []))).not.toContain("script-src");
    expect(rules(inspectorPage("https://*.vscode-cdn.net", "a.js", "a.css"))).toBe("default-src 'none'; script-src https://*.vscode-cdn.net; style-src https://*.vscode-cdn.net");
  });
});

describe("what a theme brings along", () => {
  it("is read from its files, and one that is half written counts as empty", async () => {
    write("components/key-figure.vue", "<b></b>");
    write("components/key-figure.json", '{ "label": "Key figure", "properties": [{ "key": "figure", "label": "Figure", "kind": "number" }, null, { "label": "No key" }] }');
    write("components/half.vue", "<b></b>");
    write("components/half.json", '{ "label": ');
    write("components/half.docx.vue", "<b></b>");
    write("templates/document.vue", "");
    write("templates/contact.vue", "");
    write("settings.json", '{ "groups": [{ "builtin": "colors" }, { "title": "Cover", "fields": [{ "token": "identity.logo" }, { "key": "size", "label": "Size", "type": "number" }] }] }');
    const own = await ownOf(folder);
    expect(own.components.map((c) => [c.name, c.label, c.args.map((a) => a.key)])).toEqual([["half", "half", []], ["key-figure", "Key figure", ["figure"]]]);
    expect(own.templates.sort()).toEqual(["contact", "document"]);
    expect(own.settings.map((s) => [s.key, s.kind])).toEqual([["size", "number"]]);
  });
  it("is nothing in a folder that isn't there", async () => expect(await ownOf(join(folder, "gone"))).toEqual({ components: [], templates: [], settings: [] }));
});

describe("the file that is installed", () => {
  it("says what package.json says, and has every file", () => {
    const pkg = forInstalling(source) as Record<string, string>;
    expect(pkg).toMatchObject({ name: "flawtrail-themes", version: source.version, main: "./extension.js" });
    for (const key of ["type", "private", "scripts", "devDependencies"]) expect(pkg).not.toHaveProperty(key);
    const from = join(folder, "extension");
    write("extension/package.json", JSON.stringify({ ...pkg, displayName: 'A & "B"' }));
    write("extension/kit/page/files/blåbær.woff2", "font");
    const to = join(folder, "it.vsix");
    const names = writeVsix(from, to) as string[];
    const files = Object.fromEntries(Object.entries(unzipSync(readFileSync(to))).map(([name, data]) => [name, Buffer.from(data).toString()]));
    expect(Object.keys(files)).toEqual(names);
    expect(names).toEqual(["extension.vsixmanifest", "extension/kit/page/files/blåbær.woff2", "extension/package.json", "[Content_Types].xml"]);
    const manifest = files["extension.vsixmanifest"]!;
    expect(manifest).toContain(`<Identity Language="en-US" Id="flawtrail-themes" Version="${source.version}" Publisher="Flawtrail" />`);
    expect(manifest).toContain("<DisplayName>A &amp; &quot;B&quot;</DisplayName>");
    expect(manifest).toContain('Id="Microsoft.VisualStudio.Code.Engine" Value="^1.104.0"');
    for (const [, path] of manifest.matchAll(/Path="extension\/([^"]+)"/g)) expect(["package.json", "readme.md", "LICENSE.txt", "icon.png"]).toContain(path);
    expect(files["[Content_Types].xml"]).toContain('Extension=".woff2" ContentType="font/woff2"');
  });
  it("is the same file when nothing changed", () => {
    const [one, two] = ["1.vsix", "2.vsix"].map((name) => (writeVsix(join(folder, "extension"), join(folder, name)), readFileSync(join(folder, name))));
    expect(one!.equals(two!)).toBe(true);
  });
  it("has links that work without the repository", () => {
    const repository = { url: "https://github.com/flawtrail/flawtrail.git", directory: "packages/vscode" };
    expect(onGitHub("[a](../../docs/THEME-KIT.md#get-it) ![b](pictures/x.png) [c](https://flawtrail.com) [d](#e)", repository)).toBe(
      "[a](https://github.com/flawtrail/flawtrail/blob/HEAD/docs/THEME-KIT.md#get-it) ![b](https://github.com/flawtrail/flawtrail/raw/HEAD/packages/vscode/pictures/x.png) [c](https://flawtrail.com) [d](#e)",
    );
  });
});
