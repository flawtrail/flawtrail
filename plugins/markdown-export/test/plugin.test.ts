import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import type { TestOptions } from "@flawtrail/plugin-kit/testing";
import { closeSandboxes, testPlugin } from "@flawtrail/plugin-kit/testing";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);

const ENGAGEMENT = {
  id: "e1",
  code: "PT-26-014",
  title: "Customer portal",
  type: "web_app",
  status: "delivered",
  startDate: "2026-02-02T00:00:00.000Z",
  endDate: "2026-02-13T00:00:00.000Z",
  deliveredAt: "2026-02-20T12:00:00.000Z",
  summary: "Nordlys Energi asked for a test of its portal.\n\n1. Without an account\n# As a customer",
  scope: [
    { kind: "url", value: "https://portal.example.com/a|b", notes: "Test accounts | two of them", inScope: true },
    { kind: "ip_range", value: "192.0.2.0/24", notes: "", inScope: false },
  ],
  systems: [{ id: "s1", key: "PORTAL", name: "Portal" }],
  team: [{ id: "u1", name: "Ada Holm", role: "lead" }, { id: "u2", name: "Per Dahl", role: "reviewer" }, { id: "a1", name: "Scout", role: "agent" }],
};
const finding = (n: number, more: object = {}) => ({ id: `f${n}`, ref: `PT-26-014-F${String(n).padStart(2, "0")}`, title: `Finding ${n}`, engagement: ENGAGEMENT, ...more });

type Files = Map<string, string>;
async function run(options: TestOptions, exporter = "folder"): Promise<Files> {
  const plugin = await testPlugin(folder, { engagements: [ENGAGEMENT], ...options });
  const { files } = await plugin.export(exporter, "e1");
  expect(new Set(files.map((f) => f.path.toLowerCase())).size).toBe(files.length);
  return new Map(files.map((f) => [f.path, "text" in f ? f.text : `evidence ${f.evidence}`]));
}
/** The front matter: every value is JSON, a number, a date or a list of JSON. */
function properties(page: string): Record<string, unknown> {
  const [, yaml = ""] = /^---\n([\s\S]*?)\n---\n/.exec(page) ?? [];
  const out: Record<string, unknown> = {};
  let list: unknown[] = [];
  for (const line of yaml.split("\n")) {
    const [, item, key = "", value = ""] = /^(?: {2}- (.*)|(\w+):(?: (.*))?)$/.exec(line)!;
    if (item !== undefined) list.push(JSON.parse(item));
    else out[key] = !value ? (list = []) : /^\d{4}-\d\d-\d\d$/.test(value) ? value : JSON.parse(value);
  }
  return out;
}

it("doesn't ask for findings that aren't released", async () => {
  const plugin = await testPlugin(folder);
  expect(plugin.manifest).toMatchObject({ permissions: ["read:engagements", "read:findings", "read:evidence", "read:report"], hosts: [] });
  const files = await run({ findings: [finding(1), finding(2, { released: false, title: "Still a secret" })] });
  expect([...files.keys()]).toEqual(["README.md", "findings/PT-26-014-F01.md"]);
  expect([...files.values()].join()).not.toContain("Still a secret");
});

describe("the overview", () => {
  it("has the engagement, and the findings in order", async () => {
    const readme = (await run({ findings: [finding(10, { severity: "high" }), finding(9, { severity: "high", cvss: { vector: "CVSS:3.1/x", score: 8.1 } }), finding(1, { severity: "low", status: "ready_for_retest" }), finding(11, { severity: "critical" })] })).get("README.md")!;
    expect(readme).toContain("# PT-26-014: Customer portal\n\n> **This is a copy outside Flawtrail.**");
    expect(readme).toContain("- **Type:** Web application\n- **Status:** Delivered\n- **Dates:** 2026-02-02 to 2026-02-13\n- **Delivered:** 2026-02-20\n- **Systems:** Portal (PORTAL)\n- **Exported:** 20");
    expect(readme).toContain("asked for a test of its portal.\n\n1\\. Without an account\n\\# As a customer");
    expect(readme).toContain("## Scope\n\n| Kind | Target | Notes |\n| --- | --- | --- |\n| URL | `https://portal.example.com/a\\|b` | Test accounts \\| two of them |\n\n## Out of scope\n\n| Kind | Target | Notes |\n| --- | --- | --- |\n| IP range | `192.0.2.0/24` |  |");
    expect(readme).toContain("- Ada Holm, Lead\n- Per Dahl, QA reviewer");
    expect(readme).toContain("| Critical | High | Medium | Low | Informational |\n| --- | --- | --- | --- | --- |\n| 1 | 2 | 0 | 1 | 0 |");
    expect(readme.match(/^\| \[.*$/gm)).toEqual([
      "| [PT-26-014-F11](findings/PT-26-014-F11.md) | Finding 11 | Critical |  | Open |",
      "| [PT-26-014-F09](findings/PT-26-014-F09.md) | Finding 9 | High | 8.1 | Open |",
      "| [PT-26-014-F10](findings/PT-26-014-F10.md) | Finding 10 | High |  | Open |",
      "| [PT-26-014-F01](findings/PT-26-014-F01.md) | Finding 1 | Low |  | Ready for retest |",
    ]);
  });

  it("works for an engagement without anything", async () => {
    const files = await run({ engagements: [{ id: "e1", title: "" }] });
    expect([...files.keys()]).toEqual(["README.md"]);
    expect(files.get("README.md")).toContain("There are no released findings.");
    expect(files.get("README.md")).toContain("hasn't been delivered");
  });
});

describe("a finding", () => {
  it("has its properties and its write-up", async () => {
    const files = await run({
      findings: [
        finding(7, {
          title: "Orders of others can be read", severity: "high", cvss: { vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N", score: 6.5 }, cwe: "CWE-639", tags: ["api", "access"], affected: ["https://portal.example.com/orders", "a `strange` one"], dueAt: "2026-03-20T00:00:00.000Z",
          status: "risk_accepted", riskReason: "The portal is replaced in *May*.", riskUntil: "2026-06-01T00:00:00.000Z",
          description: "# Cause\n\nNo check.\n\n```\n# not a heading\n```\n\n- ```\n  # nor this\n  ```\n\n## Detail\n\nMore.", impact: "Everyone's orders.", recommendation: "Check the owner.", references: ["https://example.com/idor?a=<b>", "OWASP *Top* 10"],
        }),
      ],
    });
    const page = files.get("findings/PT-26-014-F07.md")!;
    expect(properties(page)).toEqual({
      ref: "PT-26-014-F07", title: "Orders of others can be read", severity: "high", cvss: 6.5, cvss_vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N", cwe: "CWE-639", status: "risk_accepted", engagement: "PT-26-014",
      affected: ["https://portal.example.com/orders", "a `strange` one"], tags: ["api", "access"], released: "2026-01-02", due: "2026-03-20", updated: "2026-01-02", url: "https://flawtrail.test/findings/f7",
    });
    expect(page.slice(page.indexOf("\n# ") + 1)).toBe(
      [
        "# PT-26-014-F07: Orders of others can be read", "**Severity:** High · **CVSS:** 6.5 (`CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N`) · **Status:** Risk accepted", "## Affected", "- `https://portal.example.com/orders`\n- ``a `strange` one``", "## Description",
        "### Cause", "No check.", "```\n# not a heading\n```", "- ```\n  # nor this\n  ```", "#### Detail", "More.", "## Impact", "Everyone's orders.", "## Recommendation", "Check the owner.", "## Accepted risk", "Accepted until 2026-06-01.", "The portal is replaced in \\*May\\*.",
        "## References", "- <https://example.com/idor?a=%3Cb%3E>\n- OWASP \\*Top\\* 10\n",
      ].join("\n\n"),
    );
  });

  it("survives odd titles and an empty write-up", async () => {
    const title = `"Quoted": <b>|bold|</b> \\ [x](y) *a* \`b\` &amp; {{c}} # ---\n\u2028\u0085\u{1f512} #`;
    const files = await run({ findings: [finding(1, { title, tags: ["yes", "- no", "a: b # c", "\u007f\ud800"] }), { ...finding(2), ref: null, title: "../../etc" }, { ...finding(3), ref: null }, { ...finding(4), ref: "pt/26:014*F01" }] });
    expect([...files.keys()]).toEqual(["README.md", "findings/PT-26-014-F01.md", "findings/pt-26-014-F01-2.md", "findings/finding.md", "findings/finding-2.md"]);
    const page = files.get("findings/PT-26-014-F01.md")!;
    expect(properties(page)).toMatchObject({ title, tags: ["yes", "- no", "a: b # c", "\u007f\ufffd"] });
    expect(/^title: .*$/m.exec(page)![0]).toMatch(/^[\x20-\x7e\u{1f512}]+$/u);
    expect(page).toContain(`# PT-26-014-F01: "Quoted": \\<b\\>\\|bold\\|\\</b\\> \\\\ \\[x\\](y) \\*a\\* \\\`b\\\` \\&amp; {{c}} # --- `);
    expect(page).toContain("The write-up is empty.");
    // Still one row with five cells.
    const row = files.get("README.md")!.split("\n").find((l) => l.startsWith("| [PT-26-014-F01]"))!;
    expect(row.split(/(?<!\\)\|/)).toHaveLength(7);
  });
});

describe("evidence", () => {
  const evidence = {
    f1: [
      { id: "ev1", kind: "http" as const, caption: "Someone else's order", request: "GET /orders/2 HTTP/1.1\r\nHost: portal.example.com\r\n\r\n", response: "HTTP/1.1 200 OK\r\n\r\n```\n````js\n\u001b[2J\u0000" },
      { id: "ev2", kind: "image" as const, caption: "The [page]", fileName: "evidence-2.png" },
      { id: "ev3", kind: "text" as const, text: "PORT   STATE\n443/tcp open" },
      { id: "ev4", kind: "file" as const, caption: "Log", fileName: "../odd name?.txt" },
      { id: "ev5", kind: "image" as const, caption: "Lost" },
      { id: "ev6", kind: "note" as const, text: "# 1 of 3 shops\n\nThe *owner* said so." },
    ],
  };

  it("is shown as code, and as files", async () => {
    const files = await run({ findings: [finding(1)], evidence });
    const page = files.get("findings/PT-26-014-F01.md")!;
    expect(page.slice(page.indexOf("## Evidence"))).toBe(
      [
        "## Evidence", "### Someone else's order", "Request:", "```http\nGET /orders/2 HTTP/1.1\nHost: portal.example.com\n\n```", "Response:", "`````http\nHTTP/1.1 200 OK\n\n```\n````js\n␛[2J␀\n`````",
        "### The \\[page\\]", "![The \\[page\\]](../evidence/PT-26-014-F01-evidence-2.png)", "### Evidence 3", "```text\nPORT   STATE\n443/tcp open\n```", "### Log", "[Log](../evidence/PT-26-014-F01-..-odd-name-.txt)", "### Lost", "This picture is only in Flawtrail.", "### Evidence 6", "\\# 1 of 3 shops", "The \\*owner\\* said so.\n",
      ].join("\n\n"),
    );
    expect(files.get("evidence/PT-26-014-F01-evidence-2.png")).toBe("evidence ev2");
    expect(files.get("evidence/PT-26-014-F01-..-odd-name-.txt")).toBe("evidence ev4");
  });

  it("stays in Flawtrail when an administrator wants that", async () => {
    const files = await run({ findings: [finding(1)], evidence, settings: { evidence: false } });
    expect([...files.keys()]).toEqual(["README.md", "findings/PT-26-014-F01.md"]);
    expect(files.get("findings/PT-26-014-F01.md")).not.toContain("## Evidence");
    expect(files.get("README.md")).toContain("Evidence isn't included.");
  });
});

it("gives the text of the delivered report", async () => {
  const files = await run({ findings: [finding(1)], reports: { e1: { title: "Penetration test", subtitle: "Nordlys Energi", sections: [{ title: "", markdown: "Before the first heading." }, { title: "Summary", markdown: "## Result\n\nGood." }] } } });
  expect(files.get("README.md")).toContain("[report.md](report.md)");
  expect(files.get("report.md")).toMatch(/^# Penetration test\n\nNordlys Energi\n\n> The text of the delivered report\..*\n\nBefore the first heading\.\n\n## Summary\n\n### Result\n\nGood\.\n$/);
});

it("has the people under Team, and no AI agents", async () => {
  expect((await run({ findings: [finding(1)] })).get("README.md")).toContain("## Team\n\n- Ada Holm, Lead\n- Per Dahl, QA reviewer\n\n## Findings");
  const agents = [{ ...ENGAGEMENT, team: [{ id: "a1", name: "Scout", role: "agent" as const }] }];
  expect((await run({ engagements: agents, findings: [finding(1)] })).get("README.md")).not.toMatch(/## Team|Scout/);
});

it("puts everything in one file", async () => {
  const files = await run({ findings: [finding(1, { description: "# Cause\n\nNo check." })], evidence: { f1: [{ id: "ev1", kind: "image", caption: "Page", fileName: "evidence-1.png" }] } }, "single");
  expect([...files.keys()]).toEqual(["export.md"]);
  const text = files.get("export.md")!;
  expect(text.match(/^#+ .*$/gm)).toEqual(["# PT-26-014: Customer portal", "## Summary", "## Scope", "## Out of scope", "## Team", "## Findings", "## PT-26-014-F01: Finding 1", "### Description", "#### Cause", "### Evidence", "#### Page"]);
  expect(text).toContain("| PT-26-014-F01 | Finding 1 |");
  expect(text).toContain("This picture is only in Flawtrail and in the ZIP.");
});

describe("large engagements", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => finding(i + 1, { severity: i % 10 ? "medium" : "high", description: "Text. ".repeat(500) }));
  const each = (n: number, text: string) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i + 1}`, [{ id: `ev${i}`, text }]]));

  it("has room for hundreds of findings with evidence", async () => {
    const files = await run({ findings: many(800), evidence: each(800, "output ".repeat(1000)) });
    expect(files.size).toBe(801);
    expect(files.get("README.md")).not.toContain("too large");
    expect(files.get("findings/PT-26-014-F800.md")).toContain("## Evidence");
  });

  it("leaves out the evidence of the least severe ones before it runs out of calls or room", async () => {
    const calls = await run({ findings: many(1200), evidence: each(1200, "output") });
    expect(calls.get("README.md")).toContain("so the 500 least severe findings are without.");
    expect(calls.get("findings/PT-26-014-F1191.md")).toContain("## Evidence");
    expect(calls.get("findings/PT-26-014-F1200.md")).not.toContain("## Evidence");
    const room = await run({ findings: many(300), evidence: each(300, "0123456789".repeat(20_000)) });
    expect(room.get("README.md")).toMatch(/so the 1\d\d least severe findings are without\./);
    await expect(run({ findings: many(1901) })).rejects.toThrow("This engagement has 1901 released findings. An export can hold 1900.");
  });
});
