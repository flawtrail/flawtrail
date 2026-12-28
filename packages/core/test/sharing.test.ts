import { describe, expect, it } from "vitest";
import { pdfIsProtected, pdfPasswordProblem, reportLinkEnds, reportLinkState, type ReportLinkFacts } from "../src";

describe("whether a PDF has a password", () => {
  it("is for the engagement to choose only where the organisation leaves it to them", () => {
    expect([true, false].map((on) => pdfIsProtected("choose", on))).toEqual([true, false]);
    expect([true, false].map((on) => pdfIsProtected("always", on))).toEqual([true, true]);
    expect([true, false].map((on) => pdfIsProtected("never", on))).toEqual([false, false]);
  });
  it("is yes when nobody knows", () => expect(pdfIsProtected("something newer", false)).toBe(true));
});

describe("a password somebody writes for the PDFs", () => {
  const names = ["PT-26-011", "Customer portal", "Nordlys Energi", "Mossgate AS"];
  it.each(["lantern-gravel-otter", "Ferry 7 plum, barn!", "k7mq-3xwp-h9dt-v2ra", "aubergine under the stairs"])("takes %j", (p) => expect(pdfPasswordProblem(p, names)).toBeNull());
  it.each([
    ["short-one", "at least 14"],
    ["x".repeat(101), "at most 100"],
    ["blåbær og fløte i skogen", "A to Z"],
    ["lantern\u00a0gravel otter", "A to Z"],
    [" lantern-gravel-otter", "space"],
    ["Password2026!!", "common password"],
    ["pentest-report-2026", "common password"],
    ["NordlysEnergi2026!", "common password"],
    ["mossgate-portal-1", "common password"],
    ["aaaaaaaaaaaaaaaa", "repeated or consecutive"],
    ["abababababababab", "repeated or consecutive"],
    ["1234567890123456", "repeated or consecutive"],
    ["abcdefghijklmnop", "repeated or consecutive"],
  ])("refuses %j", (p, why) => expect(pdfPasswordProblem(p, names)).toContain(why));
});

describe("a link to a report", () => {
  const now = Date.parse("2027-01-10T12:00:00Z");
  const link: ReportLinkFacts = { createdAt: "2027-01-01T12:00:00Z", expiresAt: "2027-01-15T22:59:59Z", endedAt: null, status: "delivered", makerActive: true };
  const state = (l: Partial<ReportLinkFacts> = {}, rules: { on?: boolean; days?: number } = {}) => reportLinkState({ ...link, ...l }, { on: true, days: 90, ...rules }, now);

  it("works until its date, also when the engagement is closed", () => {
    expect(state()).toBe("open");
    expect(state({ status: "closed" })).toBe("open");
    expect(state({ expiresAt: new Date(now) })).toBe("expired");
    expect(state({ expiresAt: new Date(now + 1) })).toBe("open");
  });
  it("ends sooner when the organisation makes the longest time shorter", () => {
    expect(state({}, { days: 9 })).toBe("expired");
    expect(state({}, { days: 10 })).toBe("open");
    expect(reportLinkEnds(link, { days: 10 }).toISOString()).toBe("2027-01-11T12:00:00.000Z");
    expect(reportLinkEnds(link, { days: 90 }).toISOString()).toBe("2027-01-15T22:59:59.000Z");
  });
  it("stops while links are off, while the report is written again, and when whoever made it has left", () => {
    expect(state({}, { on: false })).toBe("off");
    for (const status of ["reporting", "active", "planned", "cancelled"]) expect(state({ status })).toBe("undelivered");
    expect(state({ makerActive: false })).toBe("orphaned");
  });
  it("never comes back once somebody ended it", () => expect(state({ endedAt: "2027-01-02T00:00:00Z" }, { on: false })).toBe("ended"));
});
