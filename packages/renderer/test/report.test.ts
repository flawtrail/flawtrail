import { loadTexts } from "@flawtrail/i18n/files";
import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { SAMPLE_DOCUMENT, SAMPLE_META, SAMPLE_REPORT_DATA, build, parseThemeTokens, type DocNode, type ReportData } from "@flawtrail/core";
import { BUILTIN_COMPONENTS, ContinuousDocument, createRenderContext, renderBlocks, themeDataAttrs, themeVars } from "../src/index";
import { STARTER_EXAMPLES, buildComponentRegistry, buildTemplateScope } from "../src/custom/index";

loadTexts();

function ctxFor(opts: { lang?: "en" | "nb"; report?: ReportData; components?: typeof BUILTIN_COMPONENTS; tokens?: unknown } = {}) {
  return createRenderContext({
    tokens: parseThemeTokens(opts.tokens ?? {}),
    meta: { ...SAMPLE_META, language: opts.lang ?? "en" },
    components: opts.components ?? BUILTIN_COMPONENTS,
    report: opts.report ?? SAMPLE_REPORT_DATA,
  });
}

async function render(doc: DocNode, opts: Parameters<typeof ctxFor>[0] = {}) {
  const ctx = ctxFor(opts);
  return renderToString(createSSRApp({ render: () => h(ContinuousDocument, { doc, ctx }) }));
}

/** Text without tags, comments and entity noise, for content checks. */
function text(html: string): string {
  return html
    .replace(/<!--.*?-->|<wbr>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ");
}

describe("pentest report", () => {
  it("lists every finding in the table, most severe first, linked to its write-up", async () => {
    const html = await render(build.doc(build.cmp("findings-table")));
    const refs = [...html.matchAll(/<td class="sk-c-ref">(F-\d+)<\/td>/g)].map((m) => m[1]);
    expect(refs).toEqual(["F-01", "F-02", "F-03", "F-04"]);
    expect(html).toMatch(/href="#h-f-01-invoices-of-other-customers-readable[a-z-]*"/);
    expect(html).toMatch(/<span class="sk-sev" data-sev="high">High<\/span>/);
    expect(text(html)).toContain("6.5");
    // No finding has a remediation status yet, so there is no status column.
    expect(html).not.toContain(">Status<");
  });

  it("filters the table by minimum severity and shows status once findings are released", async () => {
    const report = { ...SAMPLE_REPORT_DATA, findings: SAMPLE_REPORT_DATA.findings.map((f, i) => ({ ...f, status: i === 0 ? ("in_progress" as const) : null })) };
    const html = await render(build.doc(build.cmp("findings-table", { minSeverity: "medium" })), { report });
    expect([...html.matchAll(/class="sk-c-ref">(F-\d+)</g)].map((m) => m[1])).toEqual(["F-01", "F-02"]);
    expect(text(html)).toContain("In progress");
  });

  it("anchors the table links to the headings composeReport gives findings", async () => {
    const html = await render(SAMPLE_DOCUMENT);
    for (const m of html.matchAll(/class="sk-c-xref" href="#([^"]+)"/g)) expect(html).toContain(`id="${m[1]}"`);
  });

  it("writes a finding out in full: rating, classification, narrative, evidence", async () => {
    const html = await render(SAMPLE_DOCUMENT);
    const t = text(html);
    expect(t).toContain("F-01 Invoices of other customers readable by changing the invoice id");
    expect(t).toContain("CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N");
    expect(t).toContain("CWE-639: Authorization Bypass Through User-Controlled Key");
    expect(t).toContain("A01:2021 Broken Access Control");
    expect(t).toContain("GET /api/v3/invoices/{id}/pdf");
    expect(t).toContain("Names, addresses, consumption and payment history");
    expect(t).toContain("Steps to reproduce");
    expect(t).toContain("Customer A receives customer B's invoice");
    expect(t).toContain("GET /api/v3/invoices/88123412/pdf HTTP/1.1");
    expect(t).toContain("HTTP/1.1 200 OK");
    expect(t).toContain("https://owasp.org/Top10/A01_2021-Broken_Access_Control/");
    // Every finding is printed, and each finding block may break across pages.
    expect(html.match(/class="sk-c-finding"/g)?.length).toBe(4);
    expect(html).toMatch(/<div class="sk-cmp" data-name="finding" data-flow(="")?>/);
    expect(html).not.toMatch(/data-name="severity-summary" data-flow/);
  });

  it("prints a retest result", async () => {
    const report: ReportData = {
      ...SAMPLE_REPORT_DATA,
      findings: [{ ...SAMPLE_REPORT_DATA.findings[2]!, status: "resolved", retest: { result: "passed", date: "2026-12-10", tester: "Jonas Berg", note: build.doc(build.p("SameSite=Lax is now set.")) } }],
    };
    const t = text(await render(build.doc(build.cmp("finding", { id: "s3" })), { report }));
    expect(t).toContain("Fixed. Retested 10 December 2026 by Jonas Berg.");
    expect(t).toContain("SameSite=Lax is now set.");
    expect(t).toContain("Resolved");
  });

  it("says where the testers rated a finding above or below its CVSS score", async () => {
    const finding = async (severity: string, lang: "en" | "nb" = "en") => {
      const report = { ...SAMPLE_REPORT_DATA, findings: [{ ...SAMPLE_REPORT_DATA.findings[0]!, severity }] } as ReportData;
      return text(await render(build.doc(build.cmp("finding", { id: "s1" })), { report, lang }));
    };
    expect(await finding("high")).toContain("High Rated higher by the testers. CVSS alone gives Medium.");
    expect(await finding("low")).toContain("Low Rated lower by the testers. CVSS alone gives Medium.");
    expect(await finding("high", "nb")).toContain("Høy Vurdert høyere av testerne. CVSS alene gir Middels.");
    expect(await finding("medium")).not.toContain("CVSS alone");
  });

  it("counts findings by severity", async () => {
    const html = await render(build.doc(build.cmp("severity-summary")));
    const counts = [...html.matchAll(/class="sk-c-sevsum-n">(\d+)</g)].map((m) => Number(m[1]));
    expect(counts).toEqual([0, 1, 1, 1, 1, 4]);
    expect(html).toContain('aria-label="1 high, 1 medium, 1 low, 1 informational"');
  });

  it("leaves closed findings out when asked for open ones", async () => {
    const report = { ...SAMPLE_REPORT_DATA, findings: SAMPLE_REPORT_DATA.findings.map((f, i) => ({ ...f, status: i < 2 ? ("resolved" as const) : ("open" as const) })) };
    const html = await render(build.doc(build.cmp("severity-summary", { show: "open" })), { report });
    expect([...html.matchAll(/class="sk-c-sevsum-n">(\d+)</g)].map((m) => Number(m[1]))).toEqual([0, 0, 0, 1, 1, 2]);
  });

  it("lists scope with out-of-scope targets after the tested ones", async () => {
    const t = text(await render(build.doc(build.cmp("scope-table"))));
    const inAt = t.indexOf("In scope");
    const outAt = t.indexOf("Out of scope");
    expect(inAt).toBeGreaterThan(-1);
    expect(t.indexOf("https://minside.example.com")).toBeGreaterThan(inAt);
    expect(t.indexOf("https://minside.example.com")).toBeLessThan(outAt);
    expect(t.indexOf("*.payments.example.com")).toBeGreaterThan(outAt);
    expect((await render(build.doc(build.cmp("scope-table")))).replace(/<!--.*?-->/g, ""), "breaks between its parts").toContain("https://<wbr>minside.<wbr>example.<wbr>com");
    expect(t).toContain("Domain");
  });

  it("lists the activity log by day, and commands only when asked", async () => {
    const t = text(await render(build.doc(build.cmp("activity-log", { zone: "Europe/Oslo" }))));
    for (const s of ["2 November 2026", "09:10–10:05", "Aisha Rahman", "from 203.0.113.24", "4 November 2026", "10:15", "Times are in Europe/Oslo."]) expect(t).toContain(s);
    expect(t).not.toContain("nmap -sV");
    const all = text(await render(build.doc(build.cmp("activity-log", { showCommands: true, showWho: false, tag: "recon", zone: "Mars" }))));
    expect(all).toContain("nmap -sV -Pn minside.example.com");
    expect(all).toContain("Times are in UTC.");
    for (const s of ["Aisha Rahman", "ffuf", "Burp"]) expect(all).not.toContain(s);
    expect(text(await render(build.doc(build.cmp("activity-log")), { report: { ...SAMPLE_REPORT_DATA, activity: undefined } }))).toContain("No data yet");
    expect(text(await render(build.doc(build.cmp("activity-log")), { lang: "nb", report: { ...SAMPLE_REPORT_DATA, activity: { entries: SAMPLE_REPORT_DATA.activity!.entries, more: 1234 } } }))).toMatch(/Flere oppføringer i loggen enn det som vises her: 1\s234\./);
  });

  it("explains the rating scale with the organisation's deadlines", async () => {
    const t = text(await render(build.doc(build.cmp("severity-scale"))));
    expect(t).toContain("9.0–10.0");
    expect(t).toContain("30 days");
    expect(t).toContain("No deadline");
  });

  it("speaks the report language", async () => {
    const t = text(await render(SAMPLE_DOCUMENT, { lang: "nb" }));
    expect(t).toContain("Alvorlighetsgrad");
    expect(t).toContain("Anbefaling");
    expect(t).toContain("Utenfor omfang");
    expect(t).toContain("6,5");
  });

  it("shows where finding details go when the block isn't expanded", async () => {
    const t = text(await render(build.doc(build.cmp("finding-details", { minSeverity: "medium" }))));
    expect(t).toContain("Every finding appears here in full.");
    expect(t).toContain("F-01 Invoices");
    expect(t).not.toContain("F-03");
  });

  it("draws an attack path with the findings behind its steps", async () => {
    const html = await render(build.doc(build.cmp("attack-path", { id: "a1" })));
    const t = text(html);
    expect(t).toContain("Sign in with a reset link from an old email");
    // A step with its own words also names the finding; one without takes the finding's title, once.
    expect(t).toContain("F-02 Password reset tokens never expire");
    expect(t.split("Invoices of other customers readable by changing the invoice id")).toHaveLength(2);
    expect(html).toContain('href="#');
    expect(t).toContain("Names, addresses and payment history of all 312 000 customers");
    expect(text(await render(build.doc(build.cmp("attack-paths"))))).toContain("1 From a forwarded email");
    expect(text(await render(build.doc(build.cmp("attack-path", { id: "gone" }))))).toContain("No attack paths yet.");
  });

  it("says so when a finding is missing instead of failing", async () => {
    const html = await render(build.doc(build.cmp("finding", { id: "nope" })));
    expect(html).toContain("No findings.");
    expect(html).not.toContain("sk-cmp-error");
  });

  it("moves headings in nested content below the component's labels", async () => {
    const ctx = ctxFor();
    const html = await renderToString(createSSRApp({ render: () => h("div", renderBlocks(build.doc(build.h(1, "Root cause"), build.p("x")), ctx)) }));
    expect(html).toContain("<h4>Root cause</h4>");
    expect(html).not.toContain("id=");
  });

  it("themes severities", () => {
    const tokens = parseThemeTokens({ severity: { critical: "#990000", style: "solid" } });
    expect(themeVars(tokens)["--d-sev-critical"]).toBe("#990000");
    expect(themeDataAttrs(tokens)["data-severity-style"]).toBe("solid");
  });
});

describe("custom components and report data", () => {
  it("exposes findings without their write-ups", () => {
    const scope = buildTemplateScope(ctxFor(), {});
    const report = scope.report as { findings: Record<string, unknown>[]; engagement: { code: string } };
    expect(report.engagement.code).toBe("PT-26-011");
    expect(report.findings[0]).toMatchObject({ ref: "F-01", severity: "high", cvssScore: 6.5, cwe: "639", system: "Customer portal", status: null });
    for (const key of ["description", "impact", "steps", "recommendation", "evidence", "id"]) expect(report.findings[0]).not.toHaveProperty(key);
  });

  it("shows what plugins stored for reports, as text, and links to the finding", async () => {
    const EVIL = '<img src=x onerror="alert(1)">';
    const [first, second] = SAMPLE_REPORT_DATA.findings;
    const report = { ...SAMPLE_REPORT_DATA, plugins: { "two-words": { summary: "All of it" } }, findings: [{ ...first!, plugins: { radar: { marks: [{ id: "M1", name: EVIL }] } } }, second!] };
    const component = { name: "radar-marks", label: "Marks", args: [], template: `<div><p v-for="f in report.findings"><a :href="f.href">{{ f.ref }}</a> {{ f.plugins.radar?.marks.map(m => m.id + " " + m.name).join(", ") ?? "none" }}</p><i>{{ report.plugins["two-words"]?.summary }}{{ report.plugins.gone?.summary }}</i></div>` };
    const html = await render(build.doc(build.cmp("radar-marks")), { report, components: buildComponentRegistry(BUILTIN_COMPONENTS, [component]) });
    expect(html).toContain("M1 &lt;img src=x");
    expect(html).not.toContain("<img src=x");
    expect(html).toMatch(new RegExp(`href="#h-${first!.ref.toLowerCase()}-`));
    expect(html).toMatch(/none<\/p>/);
    expect(html).toContain("<i>All of it</i>");
    // A report made before a plugin stored anything has none, and says so the same way.
    const { plugins, findings } = buildTemplateScope(ctxFor(), {}).report as { plugins: object; findings: { plugins: object }[] };
    expect([plugins, findings[0]!.plugins]).toEqual([{}, {}]);
  });

  it("breaks a component across pages when its author says so", async () => {
    const component = (name: string, template: string, inline = false) => ({ name, label: name, args: [], template, inline });
    const defs = buildComponentRegistry([], [component("one-piece", "<div><p data-flow>x</p></div>"), component("long-one", "<div data-flow><p>x</p></div>"), component("in-line", "<span data-flow>x</span>", true)]);
    expect(defs.map((d) => d.flow)).toEqual([false, true, false]);
    const html = await render(build.doc(build.cmp("one-piece"), build.cmp("long-one")), { components: defs });
    expect(html).toMatch(/<div class="sk-cmp" data-name="one-piece">/);
    expect(html).toMatch(/<div class="sk-cmp" data-name="long-one" data-flow(="")?>/);
  });

  it("renders the starter examples against report data", async () => {
    const components = buildComponentRegistry(BUILTIN_COMPONENTS, STARTER_EXAMPLES);
    const html = await render(
      build.doc(
        build.cmp("findings-by-system", { title: "By system" }),
          build.cmp("engagement-brief"),
          build.cmp("scope-snapshot"),
          build.cmp("handover-note", { action: "Review milestones", due: "2026-12-18" }),
        build.p("The test found ", build.icmp("finding-count", { severity: "high" }), " high-severity finding."),
      ),
      { components },
    );
    expect(html).not.toContain("sk-cmp-error");
    const t = text(html);
    expect(t).toContain("By system");
      expect(t).toContain("Kari Nordmann");
      expect(t).toMatch(/2\s*In scope\s*1\s*Excluded/);
      expect(t).toContain("*.payments.example.com");
      expect(t).toContain("Review milestones");
      expect(t).toContain("18 December 2026");
    expect(t).toMatch(/Customer portal – 1 1 1 3/);
    expect(t).toContain("The test found 1 high-severity finding.");
  });
});
