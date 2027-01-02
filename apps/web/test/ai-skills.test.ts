import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BUILTIN_FONTS, DEFAULT_THEME_TOKENS, THEME_SECTIONS } from "@flawtrail/core";
import { asksVersion, readSearch, readSoftware } from "@flawtrail/core/inventory";
import { MCP_INPUTS } from "../server/utils/agent-tools";

// The plugin for Claude Code (ai/flawtrail) speaks of tools, guides and commands
// that are elsewhere in this repository. It has to keep up with them.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(root + path, "utf8").replaceAll("\r\n", "\n");
const json = (path: string) => JSON.parse(read(path)) as Record<string, any>;
const HOME = "ai/flawtrail";
const skills = readdirSync(`${root}${HOME}/skills`);
/** What a skill keeps in files beside it, for when it is needed. */
const references = (name: string) => (existsSync(`${root}${HOME}/skills/${name}/references`) ? readdirSync(`${root}${HOME}/skills/${name}/references`).map((f) => `references/${f}`) : []);
const whole = (name: string) => ["SKILL.md", ...references(name)].map((f) => read(`${HOME}/skills/${name}/${f}`)).join("\n");
const toolsIn = (text: string) => new Set([...text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1]!));

describe("the plugin for Claude Code", () => {
  it("is where the marketplace says it is", () => {
    const [entry] = json(".claude-plugin/marketplace.json").plugins;
    expect(entry.source).toBe(`./${HOME}`);
    const plugin = json(`${HOME}/.claude-plugin/plugin.json`);
    expect(plugin.name).toBe(entry.name);
    expect(plugin.description).toBe(entry.description);
    // Without one, people get each change. With one, only when somebody remembers to raise it.
    expect(plugin).not.toHaveProperty("version");
    expect(Object.keys(plugin.userConfig).map((k) => `\${user_config.${k}}`)).toContain(plugin.mcpServers.flawtrail.url);
  });

  it.each(skills)("%s says what it is for, in the way tools read it", (name) => {
    const text = read(`${HOME}/skills/${name}/SKILL.md`);
    const [, front] = text.split("---\n");
    expect(front).toContain(`name: ${name}\n`);
    const description = /^description: (.+)$/m.exec(front!)![1]!;
    expect(description).toMatch(/Use when /);
    expect(description.length).toBeLessThanOrEqual(1024);
    expect(description, "a colon and a space would end the YAML value").not.toMatch(/: |[<>]/);
  });

  it("names tools that exist, and all of them", () => {
    // Themes are made with the tools of the theme kit too.
    const kit = [...read("packages/theme-kit/src/mcp/tools.ts").matchAll(/= tool\(\s*"([a-z_]+)"/g)].map((m) => m[1]!);
    expect(kit).toContain("inspect_selection");
    const named = [...new Set([...toolsIn(whole("pentest")), ...toolsIn(whole("make-theme"))])];
    expect(named.filter((tool) => !kit.includes(tool)).sort()).toEqual(Object.keys(MCP_INPUTS).sort());
    for (const name of ["command-line", "find-assets"]) for (const tool of toolsIn(whole(name))) expect(Object.keys(MCP_INPUTS), tool).toContain(tool);
  });

  it("searches the inventory with what the search can read", () => {
    const written = [...whole("find-assets").matchAll(/`((?:-?[a-z]+:(?:"[^"`]*"|[^\s"`])+ ?)+)`/g)].map((m) => readSearch(m[1]!));
    expect(written.length).toBeGreaterThan(15);
    for (const s of written) {
      expect([...s.words, ...s.not]).toEqual([]);
      for (const v of [...(s.filters.software ?? []), ...(s.filters.os ?? [])]) if (asksVersion(v)) expect(readSoftware(v), v).not.toBeNull();
    }
  });

  it.each(skills)("%s links to files that are there, and to all it brings", (name) => {
    const text = read(`${HOME}/skills/${name}/SKILL.md`);
    for (const file of references(name)) expect(text, file).toContain(`](${file})`);
    for (const file of ["SKILL.md", ...references(name)]) {
      const from = `${HOME}/skills/${name}/${file}`;
      for (const [, to] of read(from).matchAll(/\]\((\.\.?\/[^)#]+|references\/[^)#]+)/g)) expect(existsSync(new URL(to!, new URL(from, new URL("../../../", import.meta.url)))), `${from}: ${to}`).toBe(true);
    }
  });

  it("names tools for bug bounty that exist, and all of the plugin's", () => {
    const named = toolsIn(whole("bug-bounty"));
    const own = (json("plugins/bounty/plugin.json").tools as { id: string }[]).map((t) => `bounty_${t.id}`);
    for (const tool of named) expect([...own, ...Object.keys(MCP_INPUTS)], tool).toContain(tool);
    expect(own.filter((tool) => !named.has(tool))).toEqual([]);
  });

  it("points at guides and plugins that are there", () => {
    const text = read(`${HOME}/skills/write-plugin/SKILL.md`);
    const paths = [...text.matchAll(/`(docs\/[A-Z-]+\.md|plugins\/example)`/g)].map((m) => m[1]!);
    expect(paths.length).toBeGreaterThan(2);
    for (const p of paths) expect(existsSync(root + p), p).toBe(true);
    const official = /most like yours: ([\s\S]+?)\n4\./.exec(text)![1]!;
    for (const [, id] of official.matchAll(/`([a-z-]+)`/g)) expect(existsSync(`${root}plugins/${id}/plugin.json`), id).toBe(true);
    const cli = read("packages/plugin-kit/src/cli.ts");
    for (const [, command] of text.matchAll(/pnpm plugin (\w+)/g)) expect(cli, command).toContain(`"${command}"`);
  });

  it("knows the files, themes and commands for making a theme", () => {
    const text = read(`${HOME}/skills/make-theme/SKILL.md`);
    const paths = [...text.matchAll(/`((?:docs|packages|themes)\/[\w./-]*)`/g)].map((m) => m[1]!);
    expect(paths.length).toBeGreaterThan(4);
    for (const p of paths) expect(existsSync(root + p), p).toBe(true);
    const named = /Of the themes that come with it,\s+([^.]+)\./.exec(text)![1]!;
    for (const [, id] of named.matchAll(/`([a-z-]+)`/g)) expect(existsSync(`${root}themes/${id}/theme.json`), id).toBe(true);
    const kit = /COMMANDS: Record<string, Command> = \{ (.+) \}/.exec(read("packages/theme-kit/src/cli.ts"))![1]!.split(", ");
    for (const [, command] of text.matchAll(/flawtrail-theme ([a-z]+)/g)) expect(kit).toContain(command);
    for (const [, command] of text.matchAll(/pnpm ([a-z]+:[a-z]+)/g)) expect(json("package.json").scripts, command).toHaveProperty([command!]);
    for (const [, section] of text.matchAll(/"builtin": "(\w+)"/g)) expect(THEME_SECTIONS).toContain(section);
    expect(read("packages/core/src/theme-packages.ts")).toContain("export const STANDARD_THEME_CODE");
    // What makes a Word file take the built-in cover.
    expect(read("packages/renderer/src/docx/index.ts")).toContain('includes("sk-cover")');
  });

  it("knows the values and fonts for a document", () => {
    const text = read(`${HOME}/skills/document-to-theme/SKILL.md`);
    const groups = Object.keys(DEFAULT_THEME_TOKENS).join("|");
    const values = [...text.matchAll(new RegExp(`\`((?:${groups})\\.(?!all|vue|rows)\\w+)\``, "g"))].map((m) => m[1]!.split("."));
    expect(values.length).toBeGreaterThan(35);
    for (const path of values) expect(DEFAULT_THEME_TOKENS, path.join(".")).toHaveProperty(path);
    const free = /made to take the same room: ([^.]+)\./.exec(text.replace(/\s+/g, " "))![1]!;
    for (const font of BUILTIN_FONTS) expect(free).not.toContain(font.family);
  });

  it.each(skills)("%s has the scripts it names", (name) => {
    const text = read(`${HOME}/skills/${name}/SKILL.md`);
    const scripts = [...text.matchAll(/\bnode ([\w-]+\.mjs)/g)].map((m) => m[1]!);
    // And what those are made of.
    for (const script of scripts) for (const [, part] of read(`${HOME}/skills/${name}/${script}`).matchAll(/ from "\.\/(\S+)"/g)) scripts.push(part!);
    expect(new Set(scripts)).toEqual(new Set(readdirSync(`${root}${HOME}/skills/${name}`).filter((f) => f !== "SKILL.md" && f !== "references")));
  });
});
