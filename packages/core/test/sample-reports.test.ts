import { addTexts } from "@flawtrail/i18n";
import { describe, expect, it } from "vitest";
import { SAMPLE_SIZES, composeReport, countBySeverity, docPlainText, retested, sampleMetaOf, sampleReportWith, sampleSectionsOf, severityFromScore } from "../src";
import english from "../../../locales/en/reports.json" with { type: "json" };
import norwegian from "../../../locales/nb/reports.json" with { type: "json" };

addTexts("en", "reports", english);
addTexts("nb", "reports", norwegian);

describe("made-up reports", () => {
  it.each(SAMPLE_SIZES)("has %i findings, the most severe first, and no two are the same", (size) => {
    const { findings } = sampleReportWith(size);
    expect(findings).toHaveLength(size);
    expect(new Set(findings.map((f) => f.title)).size).toBe(size);
    expect(findings.map((f) => f.number).toSorted((a, b) => a - b)).toEqual(Array.from({ length: size }, (_, i) => i + 1));
    const ranks = findings.map((f) => ["critical", "high", "medium", "low", "info"].indexOf(f.severity));
    expect(ranks).toEqual(ranks.toSorted((a, b) => a - b));
    if (size) expect(Object.values(countBySeverity(findings)).every(Boolean)).toBe(true);
  });
  it("is the same each time, and nobody can change it for the next one", () => {
    const once = JSON.stringify(sampleReportWith(50));
    sampleReportWith(50).findings[0]!.affected.push("x");
    expect(JSON.stringify(sampleReportWith(50))).toBe(once);
    expect(sampleReportWith(200).findings.slice(0, 5)).not.toEqual(sampleReportWith(5).findings);
  });
  it("is in the language of the report, with English for the others", () => {
    const [en, nb, de] = ["en", "nb", "de"].map((lang) => sampleReportWith(50, lang));
    expect(nb!.findings.map((f) => [f.id, f.severity, f.cvss])).toEqual(en!.findings.map((f) => [f.id, f.severity, f.cvss]));
    expect(nb!.findings.every((f, i) => f.title !== en!.findings[i]!.title && !/[{}]/.test(f.title + docPlainText(f.description)))).toBe(true);
    expect(de!.findings).toEqual(en!.findings);
  });
  it("has what a layout has to take: scores of both versions, one the testers rated otherwise, long lists and nothing at all", () => {
    const { findings } = sampleReportWith(200);
    expect(new Set(findings.map((f) => f.cvss?.version))).toEqual(new Set(["3.1", "4.0", undefined]));
    expect(findings.some((f) => f.cvss && severityFromScore(f.cvss.score) !== f.severity)).toBe(true);
    expect(findings.some((f) => f.affected.length > 10)).toBe(true);
    expect(findings.some((f) => !f.impact && !f.steps)).toBe(true);
    expect(sampleReportWith(0)).toMatchObject({ findings: [], attackPaths: [], engagement: { customer: "Mossgate" } });
  });
  it("can be a draft, delivered, or tested again", () => {
    const data = sampleReportWith(5, "nb");
    expect(sampleMetaOf(data, { lang: "nb", stage: "draft" })).toMatchObject({ status: "draft", language: "nb", subtitle: "Penetrasjonstest av webapplikasjon" });
    const again = retested(data, "nb");
    expect(new Set(again.findings.map((f) => f.status))).toEqual(new Set(["resolved", "in_progress", "risk_accepted"]));
    expect(again.findings.map((f) => f.retest?.result)).toEqual(["passed", "passed", "failed", undefined, "passed"]);
    expect(data.findings.every((f) => !f.retest)).toBe(true);
  });
  it("becomes one document, with a heading for each finding", () => {
    for (const size of SAMPLE_SIZES) {
      const data = sampleReportWith(size);
      const headings = composeReport(sampleSectionsOf(data), data).content!.filter((n) => n.type === "heading" && n.attrs?.level === 2);
      expect(headings).toHaveLength(size && size + 1);
    }
  });
});
