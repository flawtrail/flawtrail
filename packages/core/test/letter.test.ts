import { addTexts } from "@flawtrail/i18n";
import { describe, expect, it } from "vitest";
import { STANDARD_THEME_CODE, composeLetter, docPlainText, letterChoicesSchema, letterTokens, letterTotals, parseThemeTokens, walk, type LetterSource } from "../src";
import norwegian from "../../../locales/nb/reports.json";

addTexts("nb", "reports", norwegian);

const none = { found: 0, fixed: 0, accepted: 0 };
const source: LetterSource = {
  code: "PT-26-011",
  title: "Customer portal",
  type: "web_app",
  language: "en",
  from: "Fjordtest AS",
  customer: "Kystbanken",
  lead: "Henrik Moe",
  systems: ["Customer portal", "Payments API"],
  start: "2026-11-02",
  end: "2026-11-20",
  report: { version: "1.1", date: "2026-11-27" },
  counts: { critical: { found: 1, fixed: 1, accepted: 0 }, high: { found: 3, fixed: 2, accepted: 1 }, medium: none, low: { found: 2, fixed: 1, accepted: 0 }, info: none },
  today: "2026-12-26",
};
const plain = (s: Partial<LetterSource> = {}, choices: Record<string, unknown> = {}) => docPlainText(composeLetter({ ...source, ...s }, letterChoicesSchema.parse(choices)).content);
const only = (found: number, fixed: number, accepted = 0) => ({ counts: { ...source.counts, critical: none, low: none, high: { found, fixed, accepted } } });

describe("the customer letter", () => {
  it("says who tested what, when, and how it stands", () => {
    const text = plain();
    for (const part of ["Kystbanken", "26 December 2026", "Confirmation of a penetration test", "Fjordtest AS has carried out a penetration test for Kystbanken.", "Customer portal (PT-26-011)", "Customer portal, Payments API", "2 November 2026 to 20 November 2026", "Version 1.1, delivered 27 November 2026", "Henrik Moe"]) expect(text).toContain(part);
    expect(text).toContain("The test led to 6 findings. 4 are fixed, and we have tested every fix. 2 are open. For one of the open ones, the risk has been accepted. This is how it stood on 26 December 2026.");
    expect(letterTotals(source.counts)).toEqual({ found: 6, fixed: 4, accepted: 1 });
  });

  it("counts right in every case", () => {
    expect(plain(only(0, 0))).toContain("The test found nothing to report.");
    expect(plain(only(1, 0))).toContain("The test led to one finding. It is open.");
    expect(plain(only(1, 1))).toContain("It is fixed, and we have tested the fix.");
    expect(plain(only(2, 2))).toContain("All of them are fixed, and we have tested every fix.");
    expect(plain(only(3, 1))).toContain("1 is fixed, and we have tested the fix. 2 are open.");
    expect(plain(only(3, 2))).toContain("2 are fixed, and we have tested every fix. 1 is open.");
    expect(plain(only(3, 0))).toContain("All of them are open.");
    for (const [found, fixed] of [[0, 0], [1, 0], [1, 1], [2, 2], [3, 1], [3, 2], [3, 0]] as const) expect(plain({ ...only(found, fixed), language: "nb" })).not.toMatch(/undefined|NaN/);
  });

  it("is in Norwegian when the report is", () => {
    const text = plain({ language: "nb", type: "code_review" });
    for (const part of ["Bekreftelse på kodegjennomgang", "Fjordtest AS har gjennomført en kodegjennomgang for Kystbanken.", "Testen ga 6 funn. 4 er utbedret, og vi har testet hver utbedring. 2 er åpne. For ett av de åpne er risikoen akseptert. Slik var det 26. desember 2026.", "Kritisk"]) expect(text).toContain(part);
  });

  it("leaves out what is not known, and the numbers when somebody says so", () => {
    const text = plain({ customer: "", systems: [], start: "", end: "", lead: "" }, { counts: false });
    expect(text).toContain("Fjordtest AS has carried out a penetration test. ");
    expect(text).not.toMatch(/When|Tested|Critical|undefined|led to/);
    expect(text).toContain("What was found, and how to fix it, is in the report.");
    expect(plain({ start: "2026-11-02", end: "2026-11-02" })).toMatch(/When\s+2 November 2026\s/);
  });

  it("is addressed to whom they choose, with what they want to add as paragraphs", () => {
    const { content } = composeLetter(source, letterChoicesSchema.parse({ to: "Our partners", note: "First.\n\nSecond, **as it is**." }));
    expect(docPlainText(content.content![0]!)).toBe("Our partners");
    const paragraphs = content.content!.filter((n) => n.type === "paragraph").map((n) => docPlainText(n));
    expect(paragraphs).toEqual(expect.arrayContaining(["First.", "Second, **as it is**."]));
    walk(content, (n) => void expect(["componentBlock", "componentInline", "figure"]).not.toContain(n.type));
  });

  it("has the look of the report without what makes it one", () => {
    const theme = parseThemeTokens({ identity: { companyName: "Fjordtest", logo: { assetId: "a1" } }, colors: { primary: "#112233" }, page: { orientation: "landscape" }, header: { enabled: false, right: "{label}" } });
    const t = letterTokens(theme);
    expect([t.colors.primary, t.identity.logo]).toEqual(["#112233", theme.identity.logo]);
    expect([t.cover.enabled, t.toc.enabled, t.watermark.enabled, t.typography.numberedHeadings, t.page.h1NewPage, t.code]).toEqual([false, false, false, false, false, null]);
    expect(JSON.stringify([t.header, t.footer])).not.toContain("{label}");
    expect(t.header).toMatchObject({ enabled: true, showLogo: true, left: "" });
    expect(letterTokens(parseThemeTokens({})).header.left).toBe("{author}");
  });

  it("has no wide margin for drawings that aren't there", () => {
    const wide = { page: { margins: { top: 28, right: 20, bottom: 26, left: 54 } } };
    const withCode = { code: STANDARD_THEME_CODE };
    expect(letterTokens(parseThemeTokens({ ...withCode, ...wide })).page.margins).toEqual({ top: 28, right: 20, bottom: 26, left: 28 });
    expect(letterTokens(parseThemeTokens(wide)).page.margins.left).toBe(54);
  });
});
