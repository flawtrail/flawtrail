import { describe, expect, it } from "vitest";
import {
  BUILTIN_ROLES,
  CVSS_METRICS,
  DEFAULT_SLA_DAYS,
  PERMISSIONS,
  SAMPLE_DOCUMENT,
  SAMPLE_REPORT_DATA,
  STATE_TRANSITIONS,
  bySeverity,
  buildCvssVector,
  composeReport,
  countBySeverity,
  cweLabel,
  docOutline,
  dueDate,
  engagementCode,
  findingRef,
  fingerprint,
  isOverdue,
  parseCvssVector,
  ENGAGEMENT_TYPE_META,
  MEMBER_ROLE_META,
  reportSubtitle,
  roleIn,
  testTypeIn,
  scoreCvss,
  cvssShift,
  severityFromScore,
  type DocNode,
  type ReportData,
} from "../src";

describe("CVSS", () => {
  it("scores 3.1 base vectors like FIRST's calculator", () => {
    expect(scoreCvss("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H")).toMatchObject({ score: 9.8, severity: "critical", version: "3.1" });
    expect(scoreCvss("CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:L/A:H")?.score).toBe(9.9);
    expect(scoreCvss("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N")).toMatchObject({ score: 6.1, severity: "medium" });
    expect(scoreCvss("CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N")?.score).toBe(6.5);
  });

  it("scores 4.0 base vectors", () => {
    expect(scoreCvss("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N")).toMatchObject({ score: 9.3, severity: "critical", version: "4.0" });
    expect(scoreCvss("CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:L/VI:N/VA:N/SC:N/SI:N/SA:N")?.score).toBe(5.3);
  });

  it("canonicalises metric order and rejects incomplete or invalid vectors", () => {
    const r = scoreCvss("CVSS:3.1/C:H/I:H/A:H/AV:N/AC:L/PR:N/UI:N/S:U");
    expect(r?.vector).toBe("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H");
    expect(scoreCvss("CVSS:3.1/AV:N")).toBeNull();
    expect(scoreCvss("CVSS:3.1/AV:X/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H")).toBeNull();
    expect(scoreCvss("nonsense")).toBeNull();
    expect(scoreCvss("")).toBeNull();
  });

  it("round-trips metric values through a vector", () => {
    const values = parseCvssVector("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N");
    expect(Object.keys(values)).toEqual(CVSS_METRICS["4.0"].map((m) => m.key));
    expect(buildCvssVector("4.0", values)).toBe("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N");
  });

  it("maps scores to the qualitative scale", () => {
    expect([0, 0.1, 3.9, 4, 6.9, 7, 8.9, 9, 10].map(severityFromScore)).toEqual(["info", "low", "low", "medium", "medium", "high", "high", "critical", "critical"]);
    expect(severityFromScore(null)).toBeNull();
  });
});

describe("findings", () => {
  it("tells a severity that was set above or below its CVSS score", () => {
    expect(cvssShift("high", 6.5)).toEqual({ from: "medium", raised: true });
    expect(cvssShift("low", 9.1)).toEqual({ from: "critical", raised: false });
    expect(cvssShift("info", 3.1)).toEqual({ from: "low", raised: false });
    for (const [severity, score] of [["high", 7], ["info", 0], ["high", null], ["high", undefined], ["odd", 6.5]] as const) expect(cvssShift(severity, score)).toBeNull();
  });

  it("sorts and counts by severity", () => {
    const list = [{ severity: "low" }, { severity: "critical" }, { severity: "info" }, { severity: "high" }, { severity: "high" }];
    expect([...list].sort(bySeverity).map((f) => f.severity)).toEqual(["critical", "high", "high", "low", "info"]);
    expect(countBySeverity(list)).toEqual({ critical: 1, high: 2, medium: 0, low: 1, info: 1 });
  });

  it("computes SLA due dates and overdue state", () => {
    const released = new Date("2026-01-01T00:00:00Z");
    expect(dueDate("critical", released)?.toISOString()).toBe("2026-01-08T00:00:00.000Z");
    expect(dueDate("info", released)).toBeNull();
    expect(dueDate("high", released, { ...DEFAULT_SLA_DAYS, high: 14 })?.toISOString()).toBe("2026-01-15T00:00:00.000Z");
    const now = new Date("2026-02-01T00:00:00Z");
    expect(isOverdue({ status: "open", dueAt: "2026-01-08T00:00:00Z" }, now)).toBe(true);
    expect(isOverdue({ status: "resolved", dueAt: "2026-01-08T00:00:00Z" }, now)).toBe(false);
    expect(isOverdue({ status: "open", dueAt: null }, now)).toBe(false);
  });

  it("only lets reviewers approve", () => {
    const approve = STATE_TRANSITIONS.in_review.find((t) => t.to === "ready");
    expect(approve?.needs).toBe("review");
    expect(STATE_TRANSITIONS.triage.map((t) => t.to)).toEqual(["draft", "dismissed"]);
  });

  it("formats references and codes", () => {
    expect(findingRef(7)).toBe("F-07");
    expect(findingRef(12, "PT-26-014")).toBe("PT-26-014-F12");
    expect(engagementCode("PT", 2026, 14)).toBe("PT-26-014");
    expect(cweLabel("CWE-639")).toBe("CWE-639: Authorization Bypass Through User-Controlled Key");
    expect(cweLabel("99999")).toBe("CWE-99999");
  });

  it("fingerprints case- and whitespace-insensitively", () => {
    const a = fingerprint(["nuclei", "CVE-2023-1234", "https://Portal.example.com "]);
    expect(a).toBe(fingerprint(["Nuclei", "cve-2023-1234", "https://portal.example.com"]));
    expect(a).not.toBe(fingerprint(["nuclei", "CVE-2023-1234", "https://api.example.com"]));
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("roles", () => {
  it("only grants known permissions", () => {
    for (const r of BUILTIN_ROLES) for (const p of r.permissions) expect(PERMISSIONS).toHaveProperty(p);
  });

  it("keeps consultants and owners out of what isn't theirs", () => {
    const role = (k: string) => BUILTIN_ROLES.find((r) => r.key === k)!.permissions as string[];
    expect(role("consultant")).not.toContain("engagements.view_all");
    expect(role("consultant")).not.toContain("findings.review");
    expect(role("system_owner")).not.toContain("findings.write");
    expect(role("system_owner")).toContain("risk.accept");
    expect(role("agent")).toEqual(expect.arrayContaining(["agent.submit"]));
    expect(role("agent")).not.toContain("findings.write");
  });
});

describe("the line under a report's title", () => {
  it("calls only a pentest a penetration test", () => {
    expect(["api", "cloud", "code_review", "red_team", "bug_bounty", "retest", "something else"].map((t) => reportSubtitle(t))).toEqual(["API penetration test", "Cloud configuration penetration test", "Source code review", "Red team", "Bug bounty", "Retest", "something else"]);
  });
});

describe("the words of a report", () => {
  it("has one for each kind of test and each role", () => {
    for (const [type, { label }] of Object.entries(ENGAGEMENT_TYPE_META)) expect(testTypeIn("en", type)).toBe(label);
    for (const [role, { label }] of Object.entries(MEMBER_ROLE_META)) expect(roleIn("en", role)).toBe(label);
    expect([testTypeIn("en", "something else"), roleIn("en", "something else")]).toEqual(["something else", "something else"]);
  });
});

describe("report composition", () => {
  it("puts every finding in the outline under the Findings section", () => {
    const outline = docOutline(SAMPLE_DOCUMENT);
    expect(outline.filter((h) => h.level === 1).map((h) => h.text)).toEqual([
      "Executive summary", "Scope and approach", "Summary of findings", "Attack paths", "Findings", "Severity ratings",
    ]);
    const [path, ...findings] = outline.filter((h) => h.level === 2).map((h) => h.text);
    expect(path).toBe("From a forwarded email to every customer's invoices");
    expect(findings).toHaveLength(SAMPLE_REPORT_DATA.findings.length);
    expect(findings[0]).toMatch(/^F-01 Invoices/);
  });

  it("leaves out a section with only attack paths while there are none", () => {
    const block = { type: "componentBlock", attrs: { name: "attack-paths", props: {} } };
    const titles = (content: DocNode["content"], data: ReportData) => docOutline(composeReport([{ id: "a", title: "Attack paths", content: { type: "doc", content } }, { id: "b", title: "Notes", content: null }], data)).map((h) => h.text);
    const none = { ...SAMPLE_REPORT_DATA, attackPaths: [] };
    expect(titles([block, { type: "paragraph" }], none)).toEqual(["Notes"]);
    expect(titles([{ type: "paragraph", content: [{ type: "text", text: "None were found." }] }, block], none)).toEqual(["Attack paths", "Notes"]);
    expect(titles([block], SAMPLE_REPORT_DATA)).toEqual(["Attack paths", "From a forwarded email to every customer's invoices", "Notes"]);
  });

  it("says on the headings of a section what it is", () => {
    const text = { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Dates" }] }, { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Limits" }] }] };
    const roles = (role?: string) => composeReport([{ id: "a", title: "Rammer", role: role as never, content: text }, { id: "b", title: "Notes", content: null }], SAMPLE_REPORT_DATA).content!.flatMap((n) => (n.type === "heading" ? [n.attrs] : []));
    expect(roles("scope")).toEqual([{ level: 1, role: "scope" }, { level: 2 }, { level: 1, role: "scope" }, { level: 1 }]);
    // What the database could hold after a newer version of Flawtrail wrote it.
    for (const none of [undefined, "", "colophon"]) expect(roles(none)).toEqual([{ level: 1 }, { level: 2 }, { level: 1 }, { level: 1 }]);
    expect(text.content[1]!.attrs).toEqual({ level: 1 });
  });

  it("filters finding details by minimum severity", () => {
    const sections = [{ id: "f", title: "Findings", content: { type: "doc", content: [{ type: "componentBlock", attrs: { name: "finding-details", props: { minSeverity: "medium" } } }] } }];
    const out = composeReport(sections, SAMPLE_REPORT_DATA);
    expect(out.content?.filter((n) => n.type === "componentBlock").length).toBe(2);
  });
});
