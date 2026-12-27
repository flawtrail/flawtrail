import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MCP_INPUTS } from "../server/utils/agent-tools";

// The plugin for Claude Code (ai/flawtrail) speaks of tools, guides and commands
// that are elsewhere in this repository. It has to keep up with them.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(root + path, "utf8").replaceAll("\r\n", "\n");
const json = (path: string) => JSON.parse(read(path)) as Record<string, any>;
const HOME = "ai/flawtrail";
const skills = readdirSync(`${root}${HOME}/skills`);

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
    const text = read(`${HOME}/skills/pentest/SKILL.md`);
    const named = new Set([...text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1]!));
    expect([...named].sort()).toEqual(Object.keys(MCP_INPUTS).sort());
  });

  it("names tools for bug bounty that exist, and all of the plugin's", () => {
    const text = read(`${HOME}/skills/bug-bounty/SKILL.md`);
    const named = new Set([...text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1]!));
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
});
