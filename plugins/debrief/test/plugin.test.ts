import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type TestOptions } from "@flawtrail/plugin-kit/testing";
import { compile } from "../app/slidev.ts";
import type { Brief } from "../src/deck.ts";

const dir = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);
const engagement = { id: "e1", title: "Payments review", code: "FT-026" };
const context = { engagementId: engagement.id };
const person = { id: "u1", name: "Presenter" };
const options: TestOptions = {
  person, engagements: [engagement], findings: [
    { id: "f1", engagement, severity: "high", title: "Invoice ownership", impact: "Customer data exposed",
      recommendation: "Check ownership", cvss: { vector: "", score: 8 }, cwe: "639" },
    { id: "f2", engagement, severity: "critical", status: "resolved", title: "Resolved priority" },
    { id: "f3", engagement, severity: "medium", status: "ready_for_retest" },
    { id: "f4", engagement, severity: "critical", released: false, title: "Unreleased draft" },
    { id: "f5", engagement, severity: "critical", status: "false_positive" },
    { id: "f6", engagement: { ...engagement, id: "e2" }, title: "Another engagement" },
  ],
};
const setup = (extra: TestOptions = {}) => testPlugin(dir, { ...options, ...extra });

it("builds both audiences from released results and prioritizes active work", async () => {
  const p = await setup();
  const { brief } = await p.call("deck", {}, context) as { brief: Brief };
  expect(brief).toMatchObject({ total: 3, outstanding: 2, urgent: 1, retests: 1, lead: { id: "f1" } });
  const executive = await compile(brief, "executive");
  const technical = await compile(brief, "technical");
  expect(executive.slides.map(s => s.section)).toEqual(["Opening", "Summary", "Key finding", "Action plan", "Close"]);
  expect(executive.slides[2]?.body).toBe("Customer data exposed");
  expect(technical.slides[2]?.body).toBe("Check ownership");
  expect(technical.slides[2]?.lines.join(" ")).toContain("CWE-639");
  expect(technical.source).not.toMatch(/Another engagement|Unreleased draft/);
  const tool = await p.tool("markdown", { engagement: "e1", audience: "technical" });
  expect(tool).toMatchObject({ markdown: technical.source, filename: "slides.md" });
});

it("keeps notes out of decks and both agent tools, supports erasing a note", async () => {
  const p = await setup();
  const note = { section: "Key finding", text: "Private negotiation", finding: "f1" };
  await p.call("saveNote", note, context);
  expect(await p.call("deck", {}, context)).toMatchObject({ notes: { "Key finding": { text: note.text } } });
  for (const tool of ["outline", "markdown"]) {
    const result = await p.tool(tool, { engagement: "e1" });
    expect(result).toMatchObject({ href: "/engagements/e1/plugins/debrief/slides" });
    expect(JSON.stringify(result)).not.toContain(note.text);
  }
  await p.call("saveNote", { ...note, text: "" }, context);
  expect(await p.call("deck", {}, context)).toMatchObject({ notes: {} });
  await expect(p.call("saveNote", { ...note, text: "a".repeat(1801) }, context)).rejects.toThrow();
  await expect(p.call("saveNote", { ...note, section: "unknown" }, context)).rejects.toThrow();
});

it("keeps slide boundaries, template expressions and HTML in findings inert", async () => {
  const title = "New\n---\nlayout: iframe\n---\n</span><script>{{ data }}</script> & #1";
  const p = await setup({ engagements: [{ ...engagement, title }], findings: [] });
  const { brief } = await p.call("deck", {}, context) as { brief: Brief };
  const deck = await compile(brief, "executive");
  expect(deck.slides).toHaveLength(3);
  expect(deck.slides[0]?.title).toBe(title.replaceAll("\n", " "));
  expect(deck.slides[1]?.title).toBe("No released findings");
  expect(deck.source).not.toMatch(/<script>|\{\{|layout: iframe/);
});

it("counts pages without expanding the action plan or reading every detail", async () => {
  const findings = Array.from({ length: 203 }, (_, i) => ({ id: "f" + i, engagement }));
  const p = await setup({ findings });
  expect(await p.tool("outline", { engagement: "e1" })).toMatchObject({ outstanding: 203 });
  const { brief } = await p.call("deck", {}, context) as { brief: Brief };
  expect(brief.actions).toHaveLength(3);
});

it("requires a signed-in human and engagement for note calls", async () => {
  const agent = await setup({ person: { ...person, agent: true } });
  await expect(agent.call("deck", {}, context)).rejects.toThrow();
  const p = await setup();
  await expect(p.call("saveNote", { section: "Opening", text: "a" })).rejects.toThrow();
});

it("isolates private notes by presenter and engagement and ignores a supplied user ID", async () => {
  const author = { ...person };
  const p = await setup({ person: author, engagements: [engagement, { ...engagement, id: "e2" }] });
  await p.call("saveNote", { section: "Opening", text: "Discuss budget" }, context);
  const other = await p.call("deck", {}, { engagementId: "e2" });
  expect(JSON.stringify(other)).not.toContain("Discuss budget");
  author.id = "u2";
  expect(JSON.stringify(await p.call("deck", { userId: "u1" }, context))).not.toContain("Discuss budget");
  await p.call("saveNote", { section: "Opening", text: "Second presenter" }, context);
  author.id = "u1";
  const restored = await p.call("deck", {}, context);
  expect(restored).toMatchObject({ notes: { Opening: { text: "Discuss budget" } } });
  expect(JSON.stringify(restored)).not.toContain("Second presenter");
});
