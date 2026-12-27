import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { SAMPLE_META, SAMPLE_REPORT_DATA, build, defaultMeta, parseThemeTokens, type ReportData, type ReportFinding } from "@flawtrail/core";
import { openZip } from "@flawtrail/core/unzip";
import { BUILTIN_COMPONENTS, ContinuousDocument, createRenderContext } from "../src/index";
import { buildComponentRegistry, type CustomComponentSource } from "../src/custom/index";
import { wordFile } from "../src/docx";

// The report components of the MITRE ATT&CK plugin, with what it stores.

const NAMES = ["attack-matrix", "attack-techniques"];
const file = (name: string) => readFileSync(new URL(`../../../plugins/attack/components/${name}`, import.meta.url), "utf8");
const sources: CustomComponentSource[] = NAMES.map((name) => ({ name, label: name, args: [], template: file(`${name}.html`), css: file(`${name}.css`) }));
const components = buildComponentRegistry(BUILTIN_COMPONENTS, sources);

const TACTICS = { access: { id: "TA0001", name: "Initial Access", order: 2 }, creds: { id: "TA0006", name: "Credential Access", order: 8 }, collect: { id: "TA0009", name: "Collection", order: 11 }, stealth: { id: "TA0005", name: "Stealth", order: 6 }, evasion: { id: "TA0005", name: "Defense Evasion", order: 6 } };
const mark = (id: string, name: string, ...tactics: (keyof typeof TACTICS)[]) => ({ id, name, url: `https://attack.mitre.org/techniques/${id.replace(".", "/")}/`, tactics: tactics.map((t) => TACTICS[t]) });
const SPRAY = mark("T1110.003", "Brute Force: Password Spraying", "creds");
const EXPLOIT = mark("T1190", "Exploit Public-Facing Application", "access");
const ACCOUNTS = mark("T1078", "Valid Accounts", "access", "creds");

const [first] = SAMPLE_REPORT_DATA.findings;
const finding = (n: number, techniques: object[] | null, more: Partial<ReportFinding> = {}): ReportFinding => ({ ...first!, ref: `F-${n}`, title: `Finding ${n}`, status: "open", ...(techniques && { plugins: { attack: { techniques } } }), ...more });

async function render(name: string, findings: ReportFinding[], language: "en" | "nb" = "en") {
  const report: ReportData = { ...SAMPLE_REPORT_DATA, findings };
  const ctx = createRenderContext({ tokens: parseThemeTokens({}), meta: { ...SAMPLE_META, language }, components, report });
  const html = await renderToString(createSSRApp({ render: () => h(ContinuousDocument, { doc: build.doc(build.cmp(name)), ctx }) }));
  expect(html).not.toContain("sk-cmp-error");
  return html;
}
const text = (html: string) => html.replace(/<!--.*?-->|<style.*?<\/style>|<wbr>/gs, "").replace(/<\/?(a|span)\b[^>]*>/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const rows = (html: string) => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].slice(1).map((m) => text(m[1]!));

const FINDINGS = [finding(1, [SPRAY, EXPLOIT]), finding(2, [SPRAY, ACCOUNTS]), finding(3, null), finding(4, [ACCOUNTS], { status: "false_positive" })];

describe("the ATT&CK components", () => {
  it("list every technique once, in the order of the matrix, with its findings", async () => {
    const html = await render("attack-techniques", FINDINGS);
    expect(rows(html)).toEqual([
      "T1078 Valid Accounts Initial Access, Credential Access F-2 Finding 2",
      "T1190 Exploit Public-Facing Application Initial Access F-1 Finding 1",
      "T1110.003 Brute Force: Password Spraying Credential Access F-1 Finding 1 F-2 Finding 2",
    ]);
    expect(html).toContain('href="#h-f-1-finding-1"');
    expect(html).toContain('href="https://attack.mitre.org/techniques/T1110/003/"');
  });

  it("count the findings of each technique by tactic", async () => {
    expect(rows(await render("attack-matrix", FINDINGS))).toEqual(["Initial Access 1 T1078 Valid Accounts 1 T1190 Exploit Public-Facing Application", "Credential Access 1 T1078 Valid Accounts 2 T1110.003 Brute Force: Password Spraying"]);
  });

  it("keep a technique that ATT&CK no longer has, and one row for a tactic that got another name", async () => {
    const findings = [finding(1, [mark("T1562.001", "Impair Defenses: Disable or Modify Tools", "evasion")]), finding(2, [mark("T1036", "Masquerading", "stealth")])];
    expect(rows(await render("attack-techniques", findings))).toEqual(["T1036 Masquerading Stealth F-2 Finding 2", "T1562.001 Impair Defenses: Disable or Modify Tools Defense Evasion F-1 Finding 1"]);
    expect(rows(await render("attack-matrix", findings))).toEqual(["Stealth 1 T1036 Masquerading 1 T1562.001 Impair Defenses: Disable or Modify Tools"]);
  });

  it("have MITRE's notice, break across pages, and say so when there is nothing", async () => {
    for (const name of NAMES) {
      const html = await render(name, FINDINGS);
      expect(text(html)).toContain("© The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation.");
      expect(html).toMatch(new RegExp(`data-name="${name}" data-flow`));
      const empty = await render(name, [finding(3, null)], "nb");
      expect(text(empty)).toBe("Ingen av funnene har en ATT&CK-teknikk.");
      expect(empty).not.toContain("<table");
    }
    expect(text(await render("attack-techniques", FINDINGS, "nb"))).toContain("Teknikk Taktikk Funn");
  });

  it("are tables in Word too", async () => {
    const file = await wordFile({ content: build.doc(...NAMES.map((n) => build.cmp(n))), data: { ...SAMPLE_REPORT_DATA, findings: FINDINGS }, components: sources, fields: [], versions: [], meta: defaultMeta(SAMPLE_META), tokens: parseThemeTokens({}) }, { pictures: async () => new Map() });
    let xml = "";
    for (const e of await openZip(new Blob([new Uint8Array(file)]), "report.docx")) if (e.path === "word/document.xml") xml = Buffer.from(await e.read()).toString("utf8");
    const lines = xml.split("</w:p>").map((x) => [...x.matchAll(/<w:t(?: [^>]*)?>([^<]*)</g)].map((m) => m[1]).join(""));
    expect(lines).toContain("2 T1110.003 Brute Force: Password Spraying");
    expect(lines).toContain("F-2 Finding 2");
    expect(xml.match(/<w:tbl>/g)!.length).toBeGreaterThanOrEqual(2);
  });

  it("have room for a very large test", async () => {
    const many = Array.from({ length: 60 }, (_, i) => mark(`T${2000 + i}`, `Technique ${i}`, "access", i % 2 ? "creds" : "collect"));
    const findings = Array.from({ length: 250 }, (_, i) => finding(i, [many[i % 60]!, many[(i * 7) % 60]!, many[(i * 11) % 60]!].filter((m, j, all) => all.indexOf(m) === j)));
    for (const name of NAMES) expect(rows(await render(name, findings)).length).toBeGreaterThan(2);
  });
});
