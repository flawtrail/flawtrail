import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type TestOptions } from "@flawtrail/plugin-kit/testing";

const folder = fileURLToPath(new URL("..", import.meta.url));
const findings = [
  { id: "f1", ref: "PT-26-001-F01", title: "SQL injection in search", severity: "critical" as const },
  { id: "f2", ref: "PT-26-001-F02", title: "Missing header", severity: "low" as const },
];
const plugin = (o: TestOptions = {}) => testPlugin(folder, { findings, engagements: [{ id: "e1" }], person: { id: "u1", name: "Ada" }, ...o });
afterAll(closeSandboxes);

describe("the example plugin", () => {
  it("greets, with and without a finding", async () => {
    const p = await plugin({ settings: { greeting: "Hei" } });
    expect(await p.action("greet", { findingId: "f1" })).toEqual({ message: "Hei from “SQL injection in search”" });
    expect(await p.action("greet")).toEqual({ message: "Hei, Ada" });
  });

  it("sends with a token it never sees", async () => {
    const p = await plugin({ settings: { address: "https://test.example/in" }, secrets: { token: "s3cret" }, fetch: () => ({ status: 204 }) });
    expect(await p.action("send", { findingId: "f1" })).toEqual({ message: "Sent" });
    expect(p.seen.requests).toMatchObject([{ url: "https://test.example/in", method: "POST", secrets: ["token"] }]);
    expect(p.seen.requests[0]!.body).toContain("PT-26-001-F01");
    expect(p.seen.comments).toHaveLength(1);
  });
  it("says so when the address is missing or answers badly", async () => {
    await expect((await plugin()).action("send", { findingId: "f1" })).rejects.toThrow(/Fill in the test address/);
    const p = await plugin({ settings: { address: "https://test.example/in" }, fetch: () => ({ status: 500 }) });
    await expect(p.action("send", { findingId: "f1" })).rejects.toThrow(/status 500/);
    expect(p.seen.comments).toHaveLength(0);
  });

  it("lets agents count findings", async () => {
    const p = await plugin();
    expect(await p.tool("count_findings")).toContainEqual({ severity: "critical", count: 1 });
    expect(await p.tool("count_findings", { engagement: "e1" })).toContainEqual({ severity: "low", count: 1 });
  });

  it("sends an agent's note once a person has read it", async () => {
    const p = await plugin({ settings: { address: "https://test.example/in" }, fetch: () => ({ status: 204 }) });
    const note = { finding: "f1", text: "Please look at this" };
    // The agent asks. Nothing leaves Flawtrail.
    expect(await p.tool("send_note", note)).toMatchObject({ state: "waiting", input: note });
    expect(p.seen.requests).toEqual([]);
    // A person opens it, changes the text and says yes.
    expect(await p.review("send_note", note)).toMatchObject({ notes: [{ text: "This goes to test.example." }] });
    expect(await p.approve("send_note", { ...note, text: "Please look at this today" })).toEqual({ message: "Sent" });
    expect(p.seen.requests).toHaveLength(1);
    expect(p.seen.requests[0]!.body).toContain("Please look at this today");
  });
  it("tells the agent at once when a note can't be sent", async () => {
    const p = await plugin();
    await expect(p.tool("send_note", { finding: "f1", text: "Hello" })).rejects.toThrow(/Fill in the test address/);
    expect(p.seen.asked).toEqual([]);
  });

  it("remembers released findings, and counts them", async () => {
    const p = await plugin({ person: null });
    expect((await p.panel("seen", { findingId: "f1" }))?.blocks[0]).toMatchObject({ items: [{ value: "Not yet" }] });
    await p.event("released_finding", { findingId: "f1" });
    expect((await p.panel("seen", { findingId: "f1" }))?.blocks[0]).toMatchObject({ items: [{ value: "2026-01-02" }] });
    await p.schedule("count");
    expect([...p.seen.storage.values()].find((s) => s.key === "count")?.value).toBe(1);
  });

  it("counts for the home page, with the way to the rest", async () => {
    expect(await (await plugin()).widget("severities")).toMatchObject({ blocks: [{ type: "numbers", items: [{ value: 2 }, { value: 1, tone: "danger" }] }, { type: "bars", items: [{ label: "Critical", value: 1 }, { value: 0 }, { value: 0 }, { label: "Low", value: 1 }, { value: 0 }] }], actions: ["greet"], href: "/findings" });
    expect(await (await plugin({ findings: [] })).widget("severities")).toBeNull();
  });

  it("imports its list and leaves out what it can't read", async () => {
    const r = await (await plugin()).import("lines", "x.txt", "#flawtrail-example\nhigh, app.example, Open redirect\nnonsense\n");
    expect(r).toMatchObject({ issues: [{ title: "Open redirect", severity: "high", affected: ["app.example"] }], skipped: 1 });
  });

  it("exports, checks and counts", async () => {
    const p = await plugin({ settings: { longest: 20 } });
    expect((await p.export("titles", "e1")).files).toEqual([{ path: "titles.txt", text: "PT-26-001-F01\tcritical\tSQL injection in search\nPT-26-001-F02\tlow\tMissing header\n" }]);
    expect(await p.check("titles", { engagementId: "e1" })).toHaveLength(1);
    expect(await p.call("overview")).toContainEqual({ severity: "critical", count: 1 });
  });

  it("only takes notes that are signed", async () => {
    const p = await plugin({ person: null, secrets: { hookSecret: "k" } });
    const signature = createHmac("sha256", "k").update("Scan finished").digest("hex");
    expect(await p.hook("note", { query: { engagement: "e1" }, body: "Scan finished", headers: { "x-signature": "00" } })).toMatchObject({ status: 401 });
    expect(await p.hook("note", { query: { engagement: "e1" }, body: "Scan finished", headers: { "x-signature": signature } })).toMatchObject({ status: 201 });
    expect(p.seen.notes).toEqual([{ engagementId: "e1", text: "Scan finished" }]);
  });
});
