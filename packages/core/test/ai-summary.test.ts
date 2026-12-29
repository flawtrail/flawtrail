import { describe, expect, it } from "vitest";
import { aiRequestSchema, aiUserPrompt, defaultReportSections, emptyReportData, summaryFacts, summarySection, tidyAiOutput, type DocNode, type ReportFinding } from "../src";

// What the assistant is told before it writes the executive summary, and where the summary goes.

const doc = (...texts: string[]): DocNode => ({ type: "doc", content: texts.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })) });
const finding = (number: number, more: Partial<ReportFinding>): ReportFinding => ({
  id: `f${number}`, number, ref: `F-0${number}`, title: `Finding ${number}`, severity: "low", cvss: null, cwe: "", owasp: "", system: "", affected: [], description: null, impact: null, steps: null, recommendation: null, references: [], evidence: [], status: null, retest: null, ...more,
});
const report = {
  ...emptyReportData(),
  engagement: { ...emptyReportData().engagement, title: "Customer portal", type: "Web application", customer: "Havdal kommune", startDate: "2026-11-02", endDate: "2026-11-13" },
  systems: [{ key: "PORTAL", name: "Portal", criticality: "high", owner: "" }],
  scope: [
    { kind: "url" as const, value: "https://portal.example", notes: "", inScope: true, system: "" },
    { kind: "url" as const, value: "https://not-this.example", notes: "", inScope: false, system: "" },
  ],
  findings: [
    finding(1, { title: "Old library", description: doc("jQuery 1.") }),
    finding(2, { title: "Anyone can read invoices", severity: "critical", system: "Portal", description: doc("The id isn't", "checked."), impact: doc("Every customer's address is open."), recommendation: doc("Check who asks.") }),
    finding(3, { title: "Weak password rule", severity: "high", retest: { result: "passed", date: "2026-11-20", note: null, tester: "Ingrid" } }),
    finding(4, { title: "Not one after all", severity: "critical", status: "false_positive" }),
  ],
  attackPaths: [{ id: "a", title: "From guest to every invoice", severity: "critical" as const, outcome: "All invoices", steps: [] }],
};
const summarize = (more = {}) => aiRequestSchema.parse({ action: "summarize", target: { kind: "report", id: "e" }, ...more });

describe("the facts for an executive summary", () => {
  const facts = summaryFacts(report);
  it("have the worst first, with what it leads to", () => {
    const order = ["F-02 Critical: Anyone can read invoices (Portal)", "F-03 High, fixed and tested again: Weak password rule", "F-01 Low: Old library"].map((line) => facts.indexOf(line));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(facts).toContain("What it leads to: Every customer's address is open.");
    expect(facts).toContain("From guest to every invoice: All invoices");
  });
  it("say what was tested and when, and only that", () => {
    expect(facts).toContain("Period: 2026-11-02 to 2026-11-13");
    expect(facts).toContain("https://portal.example");
    expect(facts).not.toContain("not-this.example");
    expect(facts, "a false positive isn't a problem to tell about").not.toContain("Not one after all");
  });
  it("go to the assistant as data, with what the section says now and what the writer asks for", () => {
    const prompt = aiUserPrompt(summarize({ text: "Testing stopped for two days.", instruction: "Shorter" }), facts);
    expect(prompt).toContain(`<findings>\n${facts}\n</findings>`);
    expect(prompt).toContain("<passage>\nTesting stopped for two days.\n</passage>");
    expect(prompt).toMatch(/The writer asks for this.*Shorter$/s);
    expect(aiUserPrompt(summarize(), facts)).not.toContain("<passage>");
  });
});

describe("what comes back", () => {
  it.each([
    ["## Executive summary\n\nThe portal was tested.", "The portal was tested."],
    ["**Executive summary**\n\nThe portal was tested.", "The portal was tested."],
    ["**Sammendrag:**\nPortalen ble testet.", "Portalen ble testet."],
    ["**The portal** was tested.\n\n## Next", "**The portal** was tested.\n\n## Next"],
  ])("never starts with a title when the section has one: %j", (said, kept) => expect(tidyAiOutput(said, { titled: true })).toBe(kept));
  it("keeps the title of a passage somebody selected", () => expect(tidyAiOutput("## Approach\n\nWe tested.")).toBe("## Approach\n\nWe tested."));
});

describe("the section for the summary", () => {
  it("is the one with the overview by severity, whatever it is called", () => {
    const [first, ...rest] = defaultReportSections();
    expect(summarySection([...rest, { ...first!, title: "For the board" }])?.title).toBe("For the board");
  });
  it("is the one that is said to be it, before all others", () => {
    const [first, ...rest] = defaultReportSections();
    expect(summarySection([{ ...first!, role: "appendix" }, ...rest, { title: "Kort fortalt", role: "executive-summary", content: doc("x") }])?.title).toBe("Kort fortalt");
  });
  it("is found by its name otherwise, and is the first one when nothing fits", () => {
    const plain = (title: string) => ({ title, content: doc("x") });
    expect(summarySection([plain("Approach"), plain("Sammendrag for ledelsen")])?.title).toBe("Sammendrag for ledelsen");
    expect(summarySection([plain("Approach"), plain("Results")])?.title).toBe("Approach");
    expect(summarySection([])).toBeUndefined();
  });
});
