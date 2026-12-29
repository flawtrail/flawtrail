import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readTheme } from "@flawtrail/plugin-kit/theme";
import { loadTexts } from "@flawtrail/i18n/files";
import type { EditorReference } from "@flawtrail/renderer/editor-reference";
import { describe, expect, it } from "vitest";
import { open, pack } from "../src/commands/pack";
import { init } from "../src/commands/init";
import { shippedThemes } from "../src/shipped";
import { loadTheme } from "../src/theme";
import { emptyFolder, hasChrome, inPackage, inRoot, kit } from "./kit";

loadTexts();
const dir = emptyFolder();
const mossgate = inPackage("test/mossgate");
/** A copy, since what is made of a theme goes beside its folder. */
const copyOf = (from: string, name: string): string => {
  cpSync(from, join(dir, name), { recursive: true });
  return join(dir, name);
};
const quietly = async <T>(work: () => Promise<T>): Promise<T> => {
  const [out, error] = [process.stdout.write, process.stderr.write];
  process.stdout.write = process.stderr.write = () => true;
  try {
    return await work();
  } finally {
    [process.stdout.write, process.stderr.write] = [out, error];
  }
};

describe("the command", () => {
  it("starts a theme that works, checks it and says what is wrong when it doesn't", () => {
    const made = kit(["init", "kelpie", "--name", "Kelpie Pay", "--company", "Kelpie Pay", "--colour", "0a7d5c"], dir);
    expect(made).toMatchObject({ code: 0 });
    expect(JSON.parse(readFileSync(join(dir, "kelpie/theme.json"), "utf8"))).toMatchObject({ $schema: expect.stringMatching(/theme\.schema\.json$/), id: "kelpie", name: "Kelpie Pay", values: { identity: { companyName: "Kelpie Pay" }, colors: { primary: "#0a7d5c" } } });
    expect(kit(["check", "kelpie"], dir)).toMatchObject({ code: 0, out: expect.stringContaining("Kelpie Pay 1.0.0 works.") });
    expect(kit(["init", "kelpie"], dir)).toMatchObject({ code: 2, error: "kelpie isn't empty. Choose a new folder.\n" });

    const cover = join(dir, "kelpie/templates/cover.vue");
    writeFileSync(cover, readFileSync(cover, "utf8").replace("</h1>", "</h2>"));
    const wrong = kit(["check", "kelpie"], dir);
    expect(wrong).toMatchObject({ code: 1, out: expect.stringContaining("templates/cover.vue:7  Invalid end tag.") });
    const { ok, problems } = JSON.parse(kit(["check", "kelpie", "--json"], dir).out) as { ok: boolean; problems: unknown[] };
    expect(ok).toBe(false);
    expect(problems).toContainEqual(expect.objectContaining({ file: "templates/cover.vue", line: 7 }));
    expect(kit(["pack", "kelpie"], dir)).toMatchObject({ code: 1 });
  }, 60_000);

  it("keeps what a theme says from steering the terminal", () => {
    const file = join(copyOf(mossgate, "loud"), "theme.json");
    const theme = JSON.parse(readFileSync(file, "utf8")) as object;
    writeFileSync(file, JSON.stringify({ ...theme, name: "Loud\u001b[2J\u009b2J\u202e" }));
    expect(kit(["check", "loud"], dir)).toMatchObject({ code: 0, out: expect.stringContaining("Loud[2J2J 1.2.0 works.") });
    writeFileSync(file, JSON.stringify({ ...theme, "loud\u001b[2J": 1 }));
    expect(kit(["check", "loud"], dir)).toMatchObject({ code: 1, out: expect.stringContaining('Unrecognized key: "loud[2J"') });
  }, 60_000);

  it("leaves the line for editors out when asked to", () => {
    for (const more of [[], ["--from", "stripes"]]) {
      const folder = `bare${more.length}`;
      expect(kit(["init", folder, "--no-schema", ...more], dir)).toMatchObject({ code: 0 });
      for (const file of ["theme.json", "settings.json"]) expect(readFileSync(join(dir, folder, file), "utf8")).not.toContain("$schema");
      expect(kit(["check", folder], dir)).toMatchObject({ code: 0 });
    }
  }, 60_000);

  it("ends with 2 when it is used wrongly, and says how it is meant", () => {
    expect(kit([])).toMatchObject({ code: 2, out: expect.stringContaining("flawtrail-theme init") });
    expect(kit(["bake", "x"])).toMatchObject({ code: 2, error: expect.stringContaining('There is no command "bake"') });
    expect(kit(["render", mossgate, "--fromat", "pdf"])).toMatchObject({ code: 2, error: expect.stringContaining("flawtrail-theme render --help") });
    expect(JSON.parse(kit(["check", "nowhere", "--json"]).out)).toEqual({ error: "There is nothing at nowhere." });
    expect(kit(["check", "--help"])).toMatchObject({ code: 0, out: expect.stringContaining("--visual") });
  }, 60_000);

  it("says what a theme can use, by topic and by component", () => {
    expect(kit(["reference"]).out).toContain("values");
    expect(kit(["reference", "severity-summary"]).out).toContain("component.figures[]");
    expect(JSON.parse(kit(["reference", "css", "--json"]).out)).toHaveProperty("css");
    expect(kit(["reference", "nonsense"])).toMatchObject({ code: 2 });
  }, 60_000);

  it("gives a code editor all it can suggest", () => {
    expect(kit(["reference", "editor"])).toMatchObject({ code: 2, error: expect.stringContaining("--json") });
    const said = JSON.parse(kit(["reference", "editor", "--json"]).out) as EditorReference;
    const data = new Map(said.data.map((d) => [d.path, d]));
    expect(data.size).toBe(said.data.length);
    expect(data.get("doc.title")).toMatchObject({ type: "text", example: '"Customer platform"' });
    expect(data.get("doc.date")).toMatchObject({ type: "text or null" });
    expect(data.get("findings[].ref")).toMatchObject({ type: "text", example: '"F-01"' });
    expect(data.get("finding.description")).toMatchObject({ type: "formatted text or null" });
    expect(data.get("tokens.colors.primary")).toMatchObject({ type: "color", description: "Primary" });
    expect(data.get("cover.logo")).toMatchObject({ type: "text or null" });
    // Nothing is empty in every one of the reports it looks at.
    expect(said.data.filter((d) => ["", "null"].includes(d.type))).toEqual([]);

    expect(said.components.find((c) => c.name === "severity-summary")).toMatchObject({ inline: false, args: expect.arrayContaining([expect.objectContaining({ key: "show" })]), reads: expect.arrayContaining([expect.objectContaining({ path: "component.figures[].count" })]) });
    expect(said.tags.map((t) => t.name)).toEqual(["report-page", "report-flow", "report-body", "report-rich", "report-code"]);
    expect(said.tags[0]!.attributes).toContainEqual(expect.objectContaining({ name: "kind", values: ["cover"] }));
    expect(said.pages.map((p) => p.name)).toEqual(["document", "header", "footer", "background", "finding"]);
    for (const { name, syntax } of said.helpers) expect(syntax).toMatch(new RegExp(`^${name}\\(.+\\)$`));
    expect(said.directives.map((d) => d.name)).toEqual(["v-if", "v-else-if", "v-else", "v-for", "v-show", "v-text", "data-flow"]);
    for (const x of [...said.tags, ...said.pages, ...said.helpers, ...said.words, ...said.directives]) expect(x.description).not.toBe("");
  }, 60_000);

  it.skipIf(!hasChrome)("says how far it is, beside the answer for programs", () => {
    const { code, out, error } = kit(["check", mossgate, "--visual", "--sample", "0", "--lang", "en,nb", "--out", join(dir, "looked"), "--json"]);
    expect(code).toBe(0);
    const { reports } = (JSON.parse(out) as { visual: { reports: { report: string; pages: number }[] } }).visual;
    expect(error.trim().split("\n")).toEqual(reports.map((r, i) => `${i + 1} of 2: ${r.report}, ${r.pages} pages`));
    expect(reports.map((r) => r.report)).toEqual(["0-en", "0-nb"]);
  }, 120_000);

  it.skipIf(!hasChrome)("makes the PDF, the Word file and pictures, also with a report of one's own", () => {
    writeFileSync(join(dir, "report.json"), JSON.stringify({ title: "Meter readings", customer: "Nordlys Energi", language: "nb", findings: [{ title: "Anyone can read them", severity: "high", description: "**All** of them." }] }));
    const made = JSON.parse(kit(["render", mossgate, "--format", "pdf", "--report", "report.json", "--out", "r.pdf", "--json"], dir).out) as { pages: number };
    expect(made.pages).toBeGreaterThan(2);
    expect(readFileSync(join(dir, "r.pdf")).subarray(0, 5).toString()).toBe("%PDF-");
    expect(kit(["render", mossgate, "--sample", "0", "--out", "r.docx"], dir).code).toBe(0);
    expect(readFileSync(join(dir, "r.docx")).subarray(0, 2).toString()).toBe("PK");
    expect(kit(["render", mossgate, "--format", "png", "--pages", "2-3", "--out", "pages"], dir).code).toBe(0);
    expect(readdirSync(join(dir, "pages")).sort()).toEqual(["page-002.png", "page-003.png"]);
  }, 120_000);
});

describe("starting from a theme that comes with Flawtrail", () => {
  it.each(shippedThemes())("%s", async (from) => {
    const folder = join(dir, `from-${from}`);
    expect(await quietly(() => init.run([folder], { json: true, from, company: "Kelpie Pay", colour: "#7a2f5d" }))).toBe(0);
    const { theme, problems } = await loadTheme(folder);
    expect(problems).toEqual([]);
    expect(theme).toMatchObject({ id: `from-${from}`, version: "1.0.0", publisher: "Kelpie Pay", tokens: { identity: { companyName: "Kelpie Pay" } } });
    expect(theme!.source).toBeUndefined();
    expect(readFileSync(join(folder, "CHANGELOG.md"), "utf8")).toMatch(/Made from .+ by Flawtrail/);
  });
});

/** Every file in a folder, by its path. */
const filesIn = (folder: string): Record<string, string> =>
  Object.fromEntries(readdirSync(folder, { recursive: true }).map(String).sort().filter((n) => statSync(join(folder, n)).isFile()).map((n) => [n.replaceAll("\\", "/"), readFileSync(join(folder, n), "base64")]));
interface Named { id?: string; name: string }
/** A theme file as what it says, whatever order that is in. */
function saidBy(path: string): Record<string, unknown> {
  const { exportedAt: _, ...file } = JSON.parse(readFileSync(path, "utf8")) as { exportedAt?: string; demo?: string[]; assets: Named[]; components: Named[] };
  const by = (list: Named[]) => list.toSorted((a, b) => ((a.id ?? a.name) < (b.id ?? b.name) ? -1 : 1));
  return { ...file, ...(file.demo && { demo: file.demo.toSorted() }), assets: by(file.assets), components: by(file.components) };
}

// The script beside the skill needs nothing but Node, so it is written a second time.
// This is what holds the two together.
describe("packing and opening, here and with the script of the skill make-theme", () => {
  const script = (...args: string[]): string => {
    const r = spawnSync(process.execPath, [inRoot("ai/flawtrail/skills/make-theme/theme-file.mjs"), ...args], { encoding: "utf8" });
    expect(r.stderr).toBe("");
    return r.stdout.trim();
  };
  it.each([...shippedThemes().map((id) => [id, inRoot(`themes/${id}`)]), ["mossgate", mossgate]])("%s is the same", async (id, from) => {
    const folder = copyOf(from, `pack-${id}`);
    // Neither is part of a theme.
    writeFileSync(join(folder, ".flawtrail-theme"), "{}");
    for (const share of [false, true]) {
      const mine = join(dir, `${id}-${share}.json`);
      expect(await quietly(() => pack.run([folder], { share, out: mine }))).toBe(0);
      const theirs = script("pack", folder, ...(share ? ["--share"] : []));
      expect(saidBy(theirs)).toEqual(saidBy(mine));
      const [a, b] = [join(dir, `${id}-${share}-a`), join(dir, `${id}-${share}-b`)];
      expect(await quietly(() => open.run([theirs, a], {}))).toBe(0);
      script("open", theirs, b);
      expect(filesIn(b)).toEqual(filesIn(a));
    }
    expect(readTheme(readFileSync(join(dir, `${id}-true.json`), "utf8")).theme.id).toBe(id);
  });

  it("writes nothing outside the new folder", async () => {
    const bad = join(dir, "bad.json");
    writeFileSync(bad, JSON.stringify({ format: "flawtrail-theme", formatVersion: 1, name: "Bad", exportedAt: "", tokens: { code: { templates: { "../../../escaped": "x" }, styles: "", settings: { groups: [] } } }, assets: [] }));
    await expect(open.run([bad, join(dir, "deep/er/bad")], {})).rejects.toThrow(/name a theme can't have/);
    writeFileSync(bad, JSON.stringify({ format: "flawtrail-theme", formatVersion: 1, name: "Bad", exportedAt: "", tokens: {}, assets: [{ id: "../../escaped", name: "x", mime: "image/png", data: "iVBORw0KGgo=" }] }));
    await expect(open.run([bad, join(dir, "deep/er/bad")], {})).rejects.toThrow(/name a theme can't have/);
    expect(existsSync(join(dir, "escaped.png")) || existsSync(join(dir, "deep"))).toBe(false);
  });

  it("doesn't write over a folder that has something in it", async () => {
    mkdirSync(join(dir, "full"));
    writeFileSync(join(dir, "full/notes.txt"), "mine");
    await quietly(() => pack.run([mossgate], { out: join(dir, "m.json") }));
    await expect(open.run([join(dir, "m.json"), join(dir, "full")], {})).rejects.toThrow(/isn't empty/);
  });
});
