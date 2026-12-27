import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSigningKey, parseCatalog } from "@flawtrail/plugin-kit/catalog";
import { emptyCatalog, nextIssue, notesFor } from "@flawtrail/plugin-kit/listing";

describe("what is new in a version", () => {
  const log = "# Changelog\n\n## 1.10.0\n\n- One point that goes on\n  for two lines.\n- Another.\n\n## 1.1.0\n\nA sentence\nin two lines.\n";
  it("is its own part of the changelog, with a line for each point", () => {
    expect(notesFor(log, "1.10.0")).toBe("- One point that goes on for two lines.\n- Another.");
    expect(notesFor(log.replaceAll("\n", "\r\n"), "1.1.0")).toBe("A sentence in two lines.");
  });
  it("is empty for a version that isn't there", () => {
    expect(notesFor(log, "1.1")).toBe("");
    expect(notesFor(log, "10.0")).toBe("");
  });
});

describe("publishing the official plugins and themes", () => {
  const script = join(import.meta.dirname, "../../publish.ts");
  let dir = "";
  const publish = (...more: string[]) => spawnSync(process.execPath, [script, dir, ...more], { encoding: "utf8" });
  const list = () => parseCatalog(readFileSync(join(dir, "catalog.json"), "utf8"));
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "list-"));
    writeFileSync(join(dir, "catalog.json"), nextIssue(emptyCatalog()));
  });
  afterAll(() => rmSync(dir, { recursive: true }));

  it("lists every one that isn't there yet, and changes nothing the second time", () => {
    const first = publish();
    expect(first.stderr).toBe("");
    expect(first.stdout).toMatch(/Listed .*jira-.*has to be signed/s);
    const made = list();
    expect(made.plugins.every((p) => p.versions.length === 1 && p.versions[0]!.trust === "official" && p.versions[0]!.notes)).toBe(true);
    expect(readdirSync(join(dir, "plugins")).sort()).toEqual(made.plugins.map((p) => p.versions[0]!.file.slice("plugins/".length)).sort());
    expect(made.themes.map((t) => t.id)).toContain("nordic");
    expect(made.themes.every((t) => t.publisher === "Flawtrail" && t.license === "MIT" && t.versions.length === 1 && t.versions[0]!.trust === "official" && t.versions[0]!.notes)).toBe(true);
    expect(readdirSync(join(dir, "themes")).sort()).toEqual(made.themes.map((t) => t.versions[0]!.file.slice("themes/".length)).sort());
    execFileSync(process.execPath, [join(import.meta.dirname, "../../../packages/plugin-kit/src/cli.ts"), "catalog", "verify", join(dir, "catalog.json")]);
    expect(publish().stdout).toMatch(/already/);
    expect(list()).toEqual(made);
  });

  it("leaves a listed version alone when its contents differ, and says so", () => {
    const text = readFileSync(join(dir, "catalog.json"), "utf8");
    const [one] = list().plugins;
    writeFileSync(join(dir, "catalog.json"), text.replace(one!.versions[0]!.sha256, "a".repeat(64)));
    const { stderr } = publish();
    expect(stderr).toMatch(`${one!.id} ${one!.versions[0]!.version} is listed with other contents. Raise its version`);
    expect(list().plugins.find((p) => p.id === one!.id)!.versions[0]!.sha256).toBe("a".repeat(64));
    writeFileSync(join(dir, "catalog.json"), text);
  });

  it("doesn't write a list that is signed with a key nobody knows", () => {
    const before = list();
    writeFileSync(join(dir, "wrong.pem"), newSigningKey().privateKey);
    const r = publish("--key", join(dir, "wrong.pem"));
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/isn't signed by a key/);
    expect(list()).toEqual(before);
    expect(readdirSync(dir)).not.toContain("catalog.json.sig");
  });
});
