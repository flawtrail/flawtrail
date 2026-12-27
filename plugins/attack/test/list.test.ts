import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { firstSentence, fromStix, toFile, type Bundle } from "../scripts/data.ts";
import { find, LIST, nameOf, pageOf, parentOf, search, TACTICS } from "../src/list.ts";
import { ABOUT, NOTICE } from "../src/notice.ts";
import { SUGGESTED, suggest } from "../src/suggest.ts";

const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe("the list", () => {
  it("is written the way the build step writes it", () => {
    const file = readFileSync(new URL("../src/attack.json", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(file).toBe(toFile(LIST));
  });

  it("holds together", () => {
    expect(TACTICS.length).toBeGreaterThan(10);
    expect(new Set(ids(LIST.techniques)).size).toBe(LIST.techniques.length);
    for (const t of LIST.techniques) {
      expect(t.id).toMatch(/^T\d{4}(\.\d{3})?$/);
      expect(t.tactics.length, t.id).toBeGreaterThan(0);
      expect(t.tactics.every((i) => TACTICS[i]), t.id).toBe(true);
      expect(find(parentOf(t.id)), t.id).toBeDefined();
    }
  });

  it("describes every technique in a whole sentence, without markup", () => {
    for (const t of LIST.techniques) {
      expect(t.about, t.id).toMatch(/^[A-Z].{30,}\.$/);
      expect(t.about, t.id).not.toMatch(/[<>`*]|\]\(|Citation:|https?:|…/);
    }
  });

  it("is described in the README, the changelog and the screens as it is", () => {
    const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
    expect(read("README.md")).toContain(`the whole of ATT&CK for Enterprise, version ${LIST.version}: ${LIST.techniques.length} techniques and sub-techniques in ${TACTICS.length} tactics`);
    expect(read("README.md")).toContain(NOTICE);
    expect(read("CHANGELOG.md")).toContain(`ATT&CK for Enterprise ${LIST.version}`);
    expect(ABOUT).toBe(`MITRE ATT&CK for Enterprise, version ${LIST.version}. ${NOTICE}`);
  });

  it("finds by number, name and description, the closest first", () => {
    expect(ids(search("T1110")).slice(0, 3)).toEqual(["T1110", "T1110.001", "T1110.002"]);
    expect(ids(search("  Phishing ")).slice(0, 2)).toEqual(["T1566", "T1598"]);
    // The one with exactly this name before those that begin with it, those before the rest.
    expect(ids(search("scheduled task")).slice(0, 2)).toEqual(["T1053.005", "T1053"]);
    expect(ids(search("password")).slice(0, 3)).toEqual(["T1110.001", "T1110.002", "T1110.003"]);
    expect(ids(search("valid accounts")).slice(0, 5)).toEqual(["T1078", "T1078.001", "T1078.002", "T1078.003", "T1078.004"]);
    expect(ids(search("brute spraying"))).toEqual(["T1110.003"]);
    expect(search("nothing like this")).toEqual([]);
    // Short words aren't found inside "force" and "Rundll32", longer ones are in "Kerberoasting".
    expect(search("rce")).toEqual([]);
    expect(ids(search("dll"))).not.toContain("T1218.011");
    expect(ids(search("dll"))[0]).toBe("T1574.001");
    expect(ids(search("roasting"))).toEqual(["T1558.003", "T1558.004"]);
    const access = TACTICS.findIndex((t) => t.name === "Credential Access");
    expect(search("", access).every((t) => t.tactics.includes(access))).toBe(true);
    expect(search("")).toHaveLength(LIST.techniques.length);
    expect(nameOf(find("t1059.007")!)).toBe("Command and Scripting Interpreter: JavaScript");
    expect(pageOf("T1059.007")).toBe("https://attack.mitre.org/techniques/T1059/007/");
  });

  it("is searched between two key presses", () => {
    const start = performance.now();
    for (let i = 0; i < 50; i++) search("a");
    expect((performance.now() - start) / 50).toBeLessThan(20);
  });
});

describe("suggestions", () => {
  const f = { cwe: "", title: "A finding" };

  it("only have techniques that are in the list", () => {
    expect(SUGGESTED.filter((id) => !find(id))).toEqual([]);
  });

  it("come from the CWE first, then the title, then the text, and say so", () => {
    const list = suggest({ cwe: "CWE-307", title: "No rate limit on the sign-in", description: "The metadata service answers." }, []);
    expect(list.map((s) => [s.id, s.why])).toEqual([
      ["T1110.003", "CWE-307"],
      ["T1110.004", "CWE-307"],
      ["T1110.001", "CWE-307"],
      ["T1110", "“rate limit” in the title"],
      ["T1552.005", "“metadata service” in the text"],
    ]);
  });

  it("leave out what the finding has, also when it has a sub-technique of it", () => {
    expect(ids(suggest({ ...f, title: "Brute force" }, []))).toEqual(["T1110"]);
    expect(suggest({ ...f, title: "Brute force" }, [{ id: "T1110.001" }])).toEqual([]);
  });

  it("use what MITRE put in the place of techniques it withdrew", () => {
    expect(suggest({ ...f, title: "CloudTrail is disabled" }, [])).toMatchObject([{ id: "T1685.002", tactics: ["Defense Impairment"] }]);
    expect(ids(suggest({ ...f, title: "No DMARC on the domain" }, []))).toEqual(["T1684.002", "T1566"]);
  });

  it("don't read words inside other words", () => {
    expect(suggest({ ...f, title: "Resource pseudo-VPNs and suidae", description: "forced" }, [])).toEqual([]);
    expect(suggest({ ...f, cwe: "CWE-1" }, [])).toEqual([]);
  });

  it("stay quick with a very long text", () => {
    const start = performance.now();
    suggest({ ...f, description: "audit log ".repeat(200_000) }, []);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("the step that reads MITRE's file", () => {
  const known = (id: string) => [{ source_name: "mitre-attack", external_id: id }];
  const phases = (...names: string[]) => names.map((phase_name) => ({ kill_chain_name: "mitre-attack", phase_name }));
  const bundle: Bundle = {
    objects: [
      { type: "x-mitre-collection", id: "c", x_mitre_version: "99.1" },
      { type: "x-mitre-tactic", id: "t2", name: "Second", x_mitre_shortname: "second", external_references: known("TA0002") },
      { type: "x-mitre-tactic", id: "t1", name: "First", x_mitre_shortname: "first", external_references: known("TA0001") },
      { type: "x-mitre-matrix", id: "m", tactic_refs: ["t1", "t2"] },
      { type: "attack-pattern", id: "b", name: "Two", kill_chain_phases: phases("second", "first"), external_references: known("T0002"), description: "Adversaries may use `x`, e.g. in <code>cmd.exe</code> or [here](https://example.com).(Citation: A b) And more." },
      { type: "attack-pattern", id: "a", name: "One", kill_chain_phases: phases("first"), external_references: known("T0001.001") },
      { type: "attack-pattern", id: "old", name: "Old", revoked: true, kill_chain_phases: phases("gone"), external_references: known("T0003") },
      { type: "attack-pattern", id: "older", name: "Older", x_mitre_deprecated: true, external_references: known("T0004") },
      { type: "malware", id: "x", name: "Not a technique" },
    ],
  };

  it("takes what is in use, in the order of the matrix", () => {
    expect(fromStix(bundle)).toEqual({
      domain: "enterprise-attack",
      version: "99.1",
      tactics: [{ id: "TA0001", name: "First" }, { id: "TA0002", name: "Second" }],
      techniques: [
        { id: "T0001.001", name: "One", tactics: [0], about: "" },
        { id: "T0002", name: "Two", tactics: [0, 1], about: "Adversaries may use x, e.g. in cmd.exe or here." },
      ],
    });
  });

  it("stops when it doesn't understand the file", () => {
    expect(() => fromStix({ objects: [] })).toThrow("This isn't enterprise-attack.json");
    const odd = { type: "attack-pattern", id: "z", name: "Z", kill_chain_phases: phases("third"), external_references: known("T0009") };
    expect(() => fromStix({ objects: [...bundle.objects, odd] })).toThrow("T0009 has no number, name or known tactic.");
  });

  it("takes the first sentence, also when the next one begins oddly", () => {
    for (const next of ["Another one.", "`tool` is one.", "macOS has it too."]) expect(firstSentence(`They use it, etc. ${next}`)).toBe("They use it, etc.");
    expect(firstSentence("They stay on systems.The BIOS is one.")).toBe("They stay on systems.");
    expect(firstSentence("They run .NET, e.g. Node.js (i.e. JavaScript, etc.) with it. More.")).toBe("They run .NET, e.g. Node.js (i.e. JavaScript, etc.) with it.");
  });

  it("keeps descriptions short", () => {
    const text = firstSentence(`${"long words ".repeat(40)}.`);
    expect(text.length).toBeLessThanOrEqual(351);
    expect(text).toMatch(/ words…$|long…$/);
  });
});
