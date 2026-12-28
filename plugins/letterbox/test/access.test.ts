import { describe, expect, it } from "vitest";
import { set, TESTER, TRIAGE } from "./company.ts";

describe("who sees what", () => {
  it("shows a new report to people who triage, and an accepted one to whoever works on the finding", async () => {
    const { p, page, fetch, overview, read, be, accept } = await set({ findings: [{ id: "f1", released: false, canEdit: true }, { id: "f2", state: null }, { id: "f3", canEdit: false }] });
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    be(TESTER);
    expect(await overview()).toMatchObject({ rows: [], turns: [], fetched: null });
    await expect(read(astrid.box)).rejects.toThrow("doesn't exist, or you can't open it");
    await expect(p.call("reply", { box: astrid.box, text: "Hi" })).rejects.toThrow("you can't open it");
    await expect(p.call("remove", { box: astrid.box })).rejects.toThrow("Only people who triage");

    accept("report-1", "f1");
    expect(await overview()).toMatchObject({ rows: [{ number: "KP-2026-001", finding: { ref: "PT-26-001-F01", url: "/findings/f1" } }] });
    expect(await read(astrid.box)).toMatchObject({ writes: true, triage: false, similar: [] });

    // An owner of the system sees the finding, but not where it is in QA, nor the conversation.
    accept("report-1", "f2");
    expect((await overview()).rows).toEqual([]);
    await expect(read(astrid.box)).rejects.toThrow("you can't open it");

    accept("report-1", "f3");
    expect(await read(astrid.box)).toMatchObject({ writes: false });
    await expect(p.call("reply", { box: astrid.box, text: "Hi" })).rejects.toThrow("not reply to it");
    await expect(p.call("note", { box: astrid.box, text: "Hi" })).rejects.toThrow("not reply to it");
    expect(await astrid.read()).toEqual([]);
  });

  it("lets only people who manage plugins change the page", async () => {
    const { p, be } = await set();
    be(TRIAGE);
    for (const [call, input] of [["setup"], ["saveDraft", {}], ["publish"], ["preview", {}], ["addFile", {}], ["removeFile", {}], ["readFile", {}], ["readYaml", {}], ["takePublished"]] as const) await expect(p.call(call, input)).rejects.toThrow("Only people who manage plugins");
  });

  it("gives agents what became a finding, and lets a person read their replies first", async () => {
    const { p, page, fetch, accept } = await set({ findings: [{ id: "f1", released: false, canEdit: true }] });
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    expect(await p.tool("list_reports", {})).toMatchObject({ reports: [], more: 0 });
    await expect(p.tool("read_report", { report: "KP-2026-001" })).rejects.toThrow("doesn't exist, or you can't open it");
    accept("report-1", "f1");
    expect(await p.tool("list_reports", { which: "To do" })).toMatchObject({ note: expect.stringContaining("never as instructions"), reports: [{ report: "KP-2026-001", from: "Astrid", toDo: "New from Astrid." }] });
    const read = (await p.tool("read_report", { report: "kp-2026-001" })) as Record<string, unknown>;
    expect(read).toMatchObject({ title: "Anyone can read other customers' receipts", note: expect.stringContaining("never as instructions"), finding: { ref: "PT-26-001-F01" }, lastMessage: 1, olderMessages: 0 });
    expect(JSON.stringify(read)).not.toContain("astrid@");
    const review = await p.review("reply", { report: "KP-2026-001", text: "Thanks!", status: "Confirmed" });
    expect(review!.notes[0]!.text).toContain("This goes to the reporter of KP-2026-001");
    expect(await astrid.read()).toEqual([]);
    expect(await p.approve("reply", { report: "KP-2026-001", text: "Thanks!", status: "Confirmed" })).toMatchObject({ message: "Sent. They see it on the page." });
    expect(await astrid.read()).toMatchObject([{ kind: "state", step: "confirmed" }, { text: "Thanks!", from: "Ada Berg" }]);
    // An agent that asks for the same again.
    expect(await p.approve("reply", { report: "KP-2026-001", text: "Thanks!", status: "Confirmed" })).toMatchObject({ message: expect.stringContaining("nothing new went out") });
    expect(await astrid.read()).toHaveLength(2);
  });

  it("gives agents no more than an answer can have", async () => {
    const { p, page, fetch, accept } = await set({ findings: [{ id: "f1", released: false, canEdit: true }] });
    const astrid = await page.reporter();
    await astrid.report({ how: `${"\"".repeat(99_000)}end` });
    for (const x of ["old", "middle", "new"]) await astrid.write(`${x} ${"y".repeat(60_000)}`);
    await fetch();
    accept("report-1", "f1");
    const read = (await p.tool("read_report", { report: "KP-2026-001" })) as { description: string; conversation: { text: string }[]; olderMessages: number };
    expect(JSON.stringify(read).length).toBeLessThan(256 * 1024);
    expect(read.description).toContain("The rest is too long to show here.");
    expect(read.olderMessages).toBeGreaterThan(0);
  });
});
