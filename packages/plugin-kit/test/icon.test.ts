import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildPlugin } from "../src/build.ts";
import { parseCatalog } from "../src/catalog.ts";
import { iconSource } from "../src/icon.ts";
import { PackageError, readPackage, writePackage } from "../src/package.ts";

const manifest = { id: "tickets", name: "Tickets", version: "1.0.0", api: 1, description: "Makes tickets.", publisher: "S", license: "MIT" };
const svg = (inside: string, root = 'viewBox="0 0 64 64"') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${root}>${inside}</svg>`;
const PLAIN = svg('<rect width="64" height="64" rx="15" fill="#4b1650"/>');

let dir = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "flawtrail-icon-"));
  await writeFile(join(dir, "plugin.json"), JSON.stringify(manifest));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const build = async (icon: string) => {
  await writeFile(join(dir, "icon.svg"), icon);
  return buildPlugin(dir);
};
/** The file as somebody else could have made it. */
const install = (iconSvg: string) => readPackage(JSON.stringify({ ...JSON.parse(writePackage({ manifest, server: "", views: {} })), iconSvg }));

describe("a plugin's own icon", () => {
  it("travels in the file, so its hash covers it", async () => {
    await rm(join(dir, "icon.svg"), { force: true });
    const without = await buildPlugin(dir);
    expect(without.text).not.toContain("iconSvg");
    const built = await build(PLAIN);
    expect(readPackage(built.text).package.iconSvg).toBe(PLAIN);
    expect(built.hash).not.toBe(without.hash);
    expect(readPackage(built.text.replace("#4b1650", "#4b1651")).hash).not.toBe(built.hash);
  });

  it.each([
    ["a file from a drawing program", `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<!-- Made by hand -->\n${svg('<title>Tickets</title><g style="fill:#fff"><path d="M1 1h9"/></g>')}\n`],
    ["gradients and masks of its own", svg('<defs><linearGradient id="a"><stop stop-color="#fff"/></linearGradient><mask id="m"><path d="M0 0h9"/></mask><path id="p" d="M0 0h9"/></defs><rect fill="url(#a)" mask="url(\'#m\')"/><use href="#p"/><use xlink:href="#p"/>')],
    ["colours for dark screens", svg("<style>.a{fill:#000}@media (prefers-color-scheme:dark){.a{fill:#fff}}</style><path class='a' d='M0 0h9'/>")],
  ])("can be %s", async (_what, icon) => {
    expect((await build(icon)).text).toContain("iconSvg");
    expect(install(icon).package.iconSvg).toBe(icon);
  });

  it.each([
    ["a script", svg("<script>alert(1)</script>"), /has <script>/],
    ["a script under another name", svg('<s:script xmlns:s="http://www.w3.org/2000/svg">alert(1)</s:script>'), /has <s:script>/],
    ["an event attribute", svg('<rect onload="alert(1)"/>'), /has onload/],
    ["an event attribute on the picture itself", svg("", 'viewBox="0 0 1 1" ONLOAD="alert(1)"'), /has ONLOAD/],
    ["a page inside it", svg('<foreignObject><p>Sign in</p></foreignObject>'), /has <foreignObject>/],
    ["elements of another language", '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g xmlns="http://www.w3.org/1999/xhtml"/></svg>', /has xmlns=/],
    ["a picture from elsewhere", svg('<image href="https://evil.example/a.png"/>'), /has <image>/],
    ["a picture inside it", svg('<image href="data:image/png;base64,AAAA"/>'), /has <image>/],
    ["a shape from elsewhere", svg('<use href="https://evil.example/a.svg#x"/>'), /points outside the icon/],
    ["a shape from elsewhere, the old way", svg('<use xlink:href="//evil.example/a.svg#x"/>'), /points outside the icon/],
    ["a link", svg('<a href="https://evil.example"><path d="M0 0"/></a>'), /has <a>/],
    ["a moving part that changes an address", svg('<use href="#a"><set attributeName="href" to="https://evil.example"/></use>'), /has <set>/],
    ["url() to elsewhere", svg('<rect fill="url(https://evil.example/a.svg#b)"/>'), /The fill of its <rect> points outside/],
    ["url() to elsewhere, beside one of its own", svg('<rect style="fill:url(#a);mask:url( //evil.example/m )"/>'), /The style of its <rect> points outside/],
    ["url() written in another way", svg('<rect fill="\\75rl(https:evil.example)"/>'), /points outside/],
    ["another start for its addresses", svg('<g xml:base="https://evil.example/"/>'), /xml:base of its <g> points outside/],
    ["a style from elsewhere", svg('<style>@import "https://evil.example/a.css";</style>'), /@ rule/],
    ["a style from elsewhere, cut in two by a comment", svg('<style>@im<!-- -->port "a.css";</style>'), /@ rule/],
    ["a font from elsewhere", svg("<style>@font-face{font-family:a;src:url(https://evil.example/a)}</style>"), /@ rule/],
    ["url() in a style", svg("<style>rect{mask:url(#m)}</style>"), /has url\(\)/],
    ["a DOCTYPE", `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">${PLAIN}`, /DOCTYPE/],
    ["entities", `<!DOCTYPE svg [<!ENTITY a "aaaa">]>${PLAIN}`, /DOCTYPE, ENTITY/],
    ["text that only a browser would read as something else", svg('<rect fill="&#117;rl(https:evil.example)"/>'), /written as &/],
    ["CDATA", svg("<style><![CDATA[@import 'a.css';]]></style>"), /CDATA/],
    ["an instruction", `<?xml-stylesheet href="https://evil.example/a.css"?>${PLAIN}`, /isn't SVG/],
    ["another encoding", PLAIN.replace(/^/, '<?xml version="1.0" encoding="iso-2022-jp"?>'), /isn't SVG/],
    ["the same attribute twice", svg('<use href="https://evil.example" href="#a"/>'), /same thing twice/],
    ["masks in masks without end", svg(Array.from({ length: 21 }, (_, i) => `<mask id="m${i}"><rect mask="url(#m${i + 1})"/></mask>`).join("")), /21 times/],
    ["a wide picture", svg("", 'viewBox="0 0 64 32"'), /isn't square/],
    ["no size", svg("", 'width="64" height="64"'), /isn't square/],
    ["too much", svg(`<path d="${"M0 0".repeat(2100)}"/>`), /at most 8 kB/],
    ["a tag that isn't closed", svg("<g>"), /<svg> isn't closed|<g> isn't closed/],
    ["two pictures", PLAIN + PLAIN, /has to be one <svg>/],
    ["a web page", "<html><body></body></html>", /has <html>/],
    ["no SVG at all", "GIF89a", /isn't SVG/],
  ])("is refused with %s, when it is built and when it is installed", async (_what, icon, message) => {
    const said = async (run: () => unknown) => {
      const e = await Promise.resolve().then(run).then(() => null, (e: Error) => e);
      expect(e).toBeInstanceOf(PackageError);
      expect(e!.message).toMatch(/^icon\.svg can't be used\. /);
      expect(e!.message).toMatch(message);
    };
    await said(() => build(icon));
    await said(() => install(icon));
  });

  it("is only ever an address for a picture", () => {
    expect(iconSource(PLAIN)).toBe(`data:image/svg+xml;base64,${Buffer.from(PLAIN).toString("base64")}`);
    expect(iconSource(undefined)).toBe("");
  });

  it("is in the catalogue too, and a bad one there doesn't take the rest of the list with it", () => {
    const entry = (id: string, iconSvg?: string) => ({ id, name: id, description: "", publisher: "S", iconSvg, versions: [{ version: "1.0.0", sha256: "a".repeat(64), size: 10, file: `${id}.json`, trust: "reviewed", published: "2026-01-01T00:00:00Z", api: 1 }] });
    const list = { format: "flawtrail-catalog/1", name: "Flawtrail", sequence: 1, issued: "2026-01-01T00:00:00Z", expires: "2027-01-01T00:00:00Z", plugins: [entry("good", PLAIN), entry("bad", svg("<script/>")), entry("none")] };
    expect(parseCatalog(JSON.stringify(list)).plugins.map((p) => p.iconSvg)).toEqual([PLAIN, "", ""]);
  });
});
