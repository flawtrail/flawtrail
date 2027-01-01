import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vitest";
import { closeSandboxes, testPlugin } from "@flawtrail/plugin-kit/testing";
import type { Deck } from "../src/editor.ts";
import { change, refresh, slides } from "../src/editor.ts";
import { compile } from "../app/slidev.ts";

const dir = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);
const person = { id: "lead", name: "Team lead", canPlan: true };
const engagement = "e1", place = { engagementId: engagement };
const setup = () => testPlugin(dir, {
  person, engagements: [{ id: engagement, customer: "Nordlys" }, { id: "e2", customer: "Nordlys" },
    { id: "e3", customer: "Fjell" }, { id: "e4", customer: "Fjell", canWrite: false }],
  findings: [{ id: "f1", engagement: { id: engagement, title: "Review", code: "E1" }, title: "Example finding" }],
});
type State = { deck: Deck; revision: number };

it("shares revisions across the editor and MCP, rejects stale proposals and restores without losing history", async () => {
  const p = await setup();
  const title = "Board update";
  const action = { op: "edit", slide: "opening", title, audience: "executive" };
  expect(await p.call("save", { revision: 0, actions: [action] }, place)).toMatchObject({ revision: 1 });
  expect(await p.tool("outline", { engagement })).toMatchObject({ revision: 1, slides: expect.arrayContaining([expect.objectContaining({ title })]) });
  expect(JSON.stringify(await p.tool("outline", { engagement, audience: "technical" }))).not.toContain(title);
  await expect(p.tool("edit", { engagement, revision: 0, ...action })).rejects.toThrow("changed");
  expect(await p.tool("edit", { engagement, revision: 1, ...action, title: "Second draft" })).toMatchObject({ revision: 2 });
  expect(await p.call("save", { revision: 1, actions: [action] }, place)).toMatchObject({ conflict: true });
  expect(await p.call("preview", { version: 1 }, place)).toMatchObject({ pages: expect.arrayContaining([expect.objectContaining({ executive: { title } })]) });
  expect(await p.call("restore", { revision: 2, version: 1 }, place)).toMatchObject({ revision: 3 });
  const versions = (await p.tool("history", { engagement }) as { versions: { revision: number }[] }).versions;
  expect(versions.map(v => v.revision)).toEqual([3, 2, 1]);
  expect(JSON.stringify(await p.tool("outline", { engagement }))).toContain(title);
  await expect(p.tool("edit", { ...action, engagement: "e4", revision: 0 })).rejects.toThrow();
});

it("keeps field overrides, order and removals on refresh and isolates new slides", async () => {
  const p = await setup();
  const { deck } = await p.call("deck", {}, place) as State;
  change(deck, { op: "edit", slide: "opening", title: "Edited" });
  change(deck, { op: "remove", slide: "summary" });
  change(deck, { op: "duplicate", slide: "opening", newId: "custom-copy" });
  change(deck, { op: "add", title: "Takeaways", newId: "custom-added" });
  change(deck, { op: "edit", slide: "custom-copy", body: "Copy", lines: ["A", "B"] });
  change(deck, { op: "move", slide: "custom-added", position: 1 });
  refresh(deck, { ...deck.brief, title: "New title", date: "2027-09-22" });
  expect(slides(deck, "executive").slice(0, 3)).toMatchObject([{ title: "Takeaways" }, { title: "Edited", body: expect.stringContaining("2027-09-22") }, { body: "Copy", lines: ["A", "B"] }]);
  expect(slides(deck, "technical")[1]?.title).toBe("New title");
  expect(deck.pages.some(s => s.id === "summary")).toBe(false);
  change(deck, { op: "reset", slide: "opening", audience: "executive" });
  expect(slides(deck, "executive")[1]?.title).toBe("New title");
  expect(() => change(deck, { op: "move", slide: "opening", position: 0 })).toThrow();
});

it("keeps the lead finding in position and separates edits when the lead changes", async () => {
  const p = await setup();
  const { deck } = await p.call("deck", {}, place) as State;
  change(deck, { op: "move", slide: "key-finding", position: 2 });
  const next = { ...deck.brief.lead!, id: "f2", title: "New priority" };
  refresh(deck, { ...deck.brief, lead: next });
  expect(deck.pages.map(page => page.id)).toEqual(["opening", "key-finding", "summary", "action-plan", "close"]);
  change(deck, { op: "edit", slide: "key-finding", title: "Previous priority" });
  refresh(deck, { ...deck.brief, lead: { ...next, id: "f3", title: "Latest priority" } });
  expect(slides(deck, "executive").slice(1, 3)).toMatchObject([
    { section: "Custom", title: "Previous priority" }, { section: "Key finding", title: "Latest priority" },
  ]);
  expect(slides(deck, "technical")[1]?.title).toBe("New priority");
});

it("only applies customer defaults when explicitly requested and keeps Slidev input inert", async () => {
  const p = await setup();
  const brand = { op: "brand", theme: "Lagoon", name: "A <b>brand</b> & {{ name }}", font: "Georgia", accent: "#145f72" };
  await p.call("save", { revision: 0, actions: [brand] }, place);
  const at = (engagementId: string) => p.call("deck", {}, { engagementId }) as Promise<State>;
  expect((await at("e2")).deck.brand.theme).toBe("Orbit");
  await p.call("defaults", { revision: 1, version: 0 }, place);
  expect((await at("e2")).deck.brand.theme).toBe("Lagoon");
  expect((await at("e3")).deck.brand.theme).toBe("Orbit");
  const { deck } = await at("e1");
  const { source, slides: parsed } = await compile(deck.brief, "executive", deck);
  expect(source).toContain("#145f72");
  expect(source).not.toMatch(/<b>|\{\{/);
  expect(parsed.map(s => s.title)).toEqual(slides(deck, "executive").map(s => s.title));
  for (const bad of [{ accent: "#abc;url()" }, { font: "url(https://example.org)" }, { logo: "data:image/svg+xml,<svg/>" }])
    await expect(p.call("save", { revision: 1, actions: [{ ...brand, ...bad }] }, place)).rejects.toThrow();
});
