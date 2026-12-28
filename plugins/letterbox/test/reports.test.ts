import { describe, expect, it } from "vitest";
import { ADMIN, set } from "./company.ts";

describe("reports from the page", () => {
  it("come into the inbox with their files, and are deleted on the server", async () => {
    const { p, page, fetch, overview, read } = await set();
    const astrid = await page.reporter();
    await astrid.report({ asked: [{ question: "Did you *see* data?", answer: "Only my own." }], bad: { by: "cvss", vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N" } }, [{ name: "../receipt.png", type: "image/png", data: "a picture" }]);
    await fetch();
    expect(p.seen.inbox).toHaveLength(1);
    const { report } = p.seen.inbox[0]!;
    expect(report).toMatchObject({ rule: "report", group: astrid.box, title: "Anyone can read other customers' receipts", severity: "medium", cvss: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N", affected: ["https://app.kelpie.example/receipts/1"] });
    expect(report.description).toBe("Change the number at the end.\n\n**Did you \\*see\\* data?**\n\nOnly my own.");
    expect(report.hint).toBe("KP-2026-001 on security.kelpie.example, from Astrid. Reply in Letterbox.");
    // The address stays in Letterbox, because owners of systems can see a finding.
    expect(JSON.stringify(report)).not.toContain("astrid@");
    expect(p.seen.files.map((x) => [x.name, Buffer.from(x.data).toString()])).toEqual([["receipt.png", "a picture"]]);
    expect(page.boxes.get(astrid.box)!.waiting).toEqual([]);

    const { rows, turns, fetched } = await overview();
    expect(rows).toMatchObject([{ number: "KP-2026-001", who: "Astrid", word: "New", open: true, theirs: { severity: "medium", score: 6.5 }, ours: null, finding: null }]);
    expect(turns).toMatchObject([{ need: "first", text: "New from Astrid.", button: "Read and reply" }]);
    expect(fetched).toMatchObject({ error: "", warnings: [], version: "0.1.0", problems: [] });
    expect(await read(astrid.box)).toMatchObject({ email: "astrid@people.example", how: "Change the number at the end.", files: [{ name: "receipt.png", size: 9 }], entries: [], writes: true, item: { state: "waiting" } });
    expect(await p.call("count")).toBe(1);

    // Another look brings nothing new.
    await fetch();
    expect(p.seen.inbox).toHaveLength(1);
  });

  it("is answered, and the reporter can read and check it", async () => {
    const { p, page, fetch, overview, read, accept } = await set({ findings: [{ id: "f1", released: false }] });
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    expect(await p.call("reply", { box: astrid.box, text: "Thanks! We're looking at it.", next: "2099-01-08" })).toEqual({ sent: true, before: false });
    accept("report-1", "f1");
    expect(await astrid.read()).toMatchObject([
      { v: 1, kind: "state", n: 1, seen: 1, step: "read", next: "2099-01-08" },
      { v: 1, kind: "message", n: 2, seen: 1, from: "Ada Berg", text: "Thanks! We're looking at it." },
    ]);
    expect((await overview()).turns).toEqual([]);
    expect(await read(astrid.box)).toMatchObject({ word: "Accepted", by: { day: "2099-01-08", why: "next" }, entries: [{ side: "us", by: "Ada Berg", told: { step: "read", next: "2099-01-08" } }, { side: "us", text: "Thanks! We're looking at it.", waits: "" }] });

    await astrid.write("Great. It works for invoices too.", [{ name: "more.txt", type: "text/plain", data: "log" }]);
    await fetch();
    expect((await overview()).turns).toMatchObject([{ need: "answer", text: "Astrid wrote today." }]);
    expect(p.seen.attached).toMatchObject([{ to: "finding", evidence: [{ name: "more.txt" }] }]);

    // The status hasn't changed, so only what is new is said.
    await p.call("reply", { box: astrid.box, step: "confirmed", severity: "critical", why: "Invoices have addresses in them.", read: (await read(astrid.box)).last });
    expect((await astrid.read()).slice(2)).toMatchObject([{ kind: "state", n: 3, seen: 2, step: "confirmed", score: { severity: "critical", why: "Invoices have addresses in them." } }]);
    expect((await overview()).rows).toMatchObject([{ word: "Confirmed", ours: { severity: "critical" } }]);
    await expect(p.call("reply", { box: astrid.box, step: "confirmed", severity: "critical" })).rejects.toThrow("There is nothing to send yet.");

    await p.call("reply", { box: astrid.box, step: "fixed", text: "Fixed today." });
    expect(await overview()).toMatchObject({ turns: [], rows: [{ word: "Fixed", open: false }], numbers: { waiting: 0, real: { yes: 1, of: 1 }, fix: 0 } });
  });

  it("needs no reply when somebody says so, and keeps notes to the team", async () => {
    const { p, page, fetch, overview, read } = await set();
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    await p.call("reply", { box: astrid.box, text: "Thanks!" });
    astrid.seen = 2;
    await astrid.write("You're welcome.");
    await fetch();
    expect((await overview()).turns).toMatchObject([{ need: "answer" }]);
    await p.call("handled", { box: astrid.box, read: 1 });
    expect((await overview()).turns).toMatchObject([{ need: "answer" }]);
    await p.call("handled", { box: astrid.box, read: (await read(astrid.box)).last });
    // What is left is to decide what becomes of it.
    expect((await overview()).turns).toMatchObject([{ need: "decide" }]);
    await p.call("note", { box: astrid.box, text: "Ask the invoice team." });
    expect((await read(astrid.box)).entries.at(-1)).toMatchObject({ side: "note", by: "Ada Berg", text: "Ask the invoice team." });
    expect(JSON.stringify(await astrid.read())).not.toContain("invoice team");
  });

  it("isn't answered before somebody has read it", async () => {
    const { p, page, fetch, overview, read } = await set();
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    const { last } = await read(astrid.box);
    // This comes in while Ada writes.
    await astrid.write("Stop, it's worse than I thought.");
    await fetch();
    await p.call("reply", { box: astrid.box, text: "Thanks!", read: last });
    expect((await astrid.read()).map((l) => l.seen)).toEqual([1, 1]);
    expect((await overview()).turns).toMatchObject([{ need: "answer" }]);
    await p.call("reply", { box: astrid.box, text: "Oh!", read: 99 });
    expect((await astrid.read()).at(-1)).toMatchObject({ seen: 2 });
  });

  it("has a number of its own, whatever the server says", async () => {
    const { page, fetch, overview } = await set();
    const [astrid, bo] = [await page.reporter(), await page.reporter()];
    await astrid.report();
    await bo.report({ title: "Another" });
    page.boxes.get(bo.box)!.number = "KP-2026-001";
    await fetch();
    expect((await overview()).rows.map((r) => r.number).toSorted()).toEqual(["KP-2026-001", `KP-2026-001-${bo.box.slice(0, 4)}`]);
  });

  it("is closed with a reason, which also dismisses it in the inbox", async () => {
    const { p, page, fetch, overview, read } = await set();
    const [astrid, bo] = [await page.reporter(), await page.reporter()];
    await astrid.report({}, [], { at: "2026-12-01T09:00:00.000Z" });
    await bo.report({ title: "Other customers' receipts can be read", name: "" });
    await fetch();
    expect((await read(bo.box)).similar).toMatchObject([{ box: astrid.box, number: "KP-2026-001" }]);
    await expect(p.call("reply", { box: bo.box, step: "closed" })).rejects.toThrow("Say why you're closing it.");
    await p.call("reply", { box: bo.box, step: "closed", reason: "Somebody reported it before you.", same: astrid.box });
    expect(await bo.read()).toMatchObject([{ kind: "state", step: "closed", reason: "Somebody reported it before you." }]);
    expect(p.seen.inbox[1]).toMatchObject({ state: "dismissed", reason: "Somebody reported it before you." });
    expect((await overview()).rows.find((r) => r.box === bo.box)).toMatchObject({ word: "Duplicate", open: false, who: "" });
    expect((await read(bo.box)).same).toEqual({ box: astrid.box, number: "KP-2026-001" });
  });

  it("can hide who writes from the reporter, but not from the team", async () => {
    const { p, page, fetch, read } = await set({ settings: { sender: "team" } });
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    await p.call("reply", { box: astrid.box, text: "Hello" });
    expect((await astrid.read())[1]).toMatchObject({ kind: "message", from: "" });
    expect((await read(astrid.box)).entries[1]).toMatchObject({ by: "Ada Berg" });
  });

  it("reminds of promises, and of what became of the finding", async () => {
    const { p, page, fetch, overview, accept, be } = await set({ findings: [{ id: "f1", severity: "high", canEdit: true, released: false }] });
    be(ADMIN);
    await p.call("saveDraft", { name: "Kelpie Pay", response: { first: "3 days", updates: "2 weeks", fixed: { high: "30 days" } } });
    await p.call("publish");
    const astrid = await page.reporter();
    await astrid.report({}, [], { at: new Date(Date.now() - 5 * 86_400_000).toISOString() });
    await fetch();
    expect(await overview()).toMatchObject({ rows: [{ late: true }], turns: [{ text: "New from Astrid. You promise a first response 2 days late." }] });
    await p.call("reply", { box: astrid.box, text: "Thanks!" });
    expect((await overview()).turns).toMatchObject([{ need: "decide" }]);
    accept("report-1", "f1");
    expect((await overview()).turns).toEqual([]);
    p.findings.get("f1")!.status = "resolved";
    expect((await overview()).turns).toMatchObject([{ need: "fixed", text: "PT-26-001-F01 is resolved. Astrid doesn't know yet." }]);
  });
});
