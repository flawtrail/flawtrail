import { describe, expect, it } from "vitest";
import { publicKeys, makeKeys } from "@flawtrail/plugin-kit/keys";
import { set, TRIAGE } from "./company.ts";

const no = (status: number, message = "") => ({ status, body: message ? { message } : "" });

describe("when something is down", () => {
  it("keeps a reply that didn't arrive and sends it again, as it was", async () => {
    const { p, page, fetch, overview, read } = await set();
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    page.instead = (r) => (r.method === "POST" ? { status: 503, body: "" } : undefined);
    expect(await p.call("reply", { box: astrid.box, text: "One" })).toEqual({ sent: false, before: false });
    expect((await overview()).turns).toMatchObject([{ need: "deliver" }]);
    await p.call("reply", { box: astrid.box, text: "Two" });
    // The status is only told once, also when nobody knows whether it arrived.
    await expect(p.call("dontSend", { box: astrid.box, id: (await read(astrid.box)).entries[0]!.id })).rejects.toThrow("It may have arrived already");
    page.instead = undefined;
    await fetch();
    expect((await astrid.read()).map((l) => [l.kind, l.n, l.text])).toEqual([["state", 1, undefined], ["message", 2, "One"], ["message", 3, "Two"]]);
    expect((await read(astrid.box)).entries.every((e) => !e.waits)).toBe(true);
  });

  it("can take back what the page said no to, and the rest moves up", async () => {
    const { p, page, fetch, read } = await set();
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    page.instead = (r) => (r.method === "POST" ? no(503) : undefined);
    await p.call("reply", { box: astrid.box, step: "confirmed" });
    await p.call("reply", { box: astrid.box, step: "fixed" });
    await p.call("reply", { box: astrid.box, text: "Three" });
    // The first one goes through, and the second one doesn't.
    let posts = 0;
    page.instead = (r) => (r.method === "POST" && ++posts > 1 ? no(400, "No.") : undefined);
    await fetch();
    const { entries, told } = await read(astrid.box);
    expect(entries).toMatchObject([{ waits: "" }, { waits: "No.", refused: true }, { text: "Three", refused: false }]);
    expect(told).toMatchObject({ step: "fixed" });
    await p.call("dontSend", { box: astrid.box, id: entries[1]!.id });
    expect((await read(astrid.box)).told).toEqual({ step: "confirmed" });
    page.instead = undefined;
    await fetch();
    expect(await astrid.read()).toMatchObject([{ n: 1, step: "confirmed" }, { kind: "message", n: 2, text: "Three" }]);
  });

  it("doesn't take back what may have arrived", async () => {
    const { p, page, fetch, read } = await set();
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    // It arrives, but the answer is lost. After that, the server says no because of its clock.
    page.instead = (r) => (r.method === "POST" ? (void page.answer(r), no(504)) : undefined);
    await p.call("reply", { box: astrid.box, step: "confirmed" });
    page.instead = (r) => (r.method === "POST" ? no(401, "No.") : undefined);
    await fetch();
    const [entry] = (await read(astrid.box)).entries;
    expect(entry).toMatchObject({ waits: "No.", refused: false });
    await expect(p.call("dontSend", { box: astrid.box, id: entry!.id })).rejects.toThrow("It may have arrived already");
    expect(await astrid.read()).toMatchObject([{ n: 1, step: "confirmed" }]);
  });

  it("writes a reply once, however often the button is pressed", async () => {
    const { p, page, fetch, read } = await set();
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    const reply = { box: astrid.box, text: "Thanks!", once: "a" };
    page.instead = (r) => (r.method === "POST" ? no(503) : undefined);
    expect(await p.call("reply", reply)).toEqual({ sent: false, before: false });
    page.instead = undefined;
    expect(await p.call("reply", reply)).toEqual({ sent: true, before: true });
    expect(await p.call("reply", reply)).toEqual({ sent: true, before: true });
    expect((await astrid.read()).map((l) => l.kind)).toEqual(["state", "message"]);
    // The same words once more, on purpose.
    await p.call("reply", { ...reply, once: "b" });
    expect((await read(astrid.box)).entries).toHaveLength(3);
    // What it repeats is looked at before anything goes out.
    await expect(p.call("reply", { box: astrid.box, step: "closed", reason: "Twice.", same: "0000000000000000" })).rejects.toThrow("The other report doesn't exist.");
    expect(await astrid.read()).toHaveLength(3);
  });

  it("gives the text back when the page says no", async () => {
    const { p, page, fetch, read } = await set();
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    page.instead = (r) => (r.method === "POST" ? { status: 413, body: { error: "size" } } : undefined);
    await expect(p.call("reply", { box: astrid.box, text: "One" })).rejects.toThrow("This is too large for the page.");
    expect((await read(astrid.box)).entries).toEqual([]);
    page.instead = undefined;
    await p.call("reply", { box: astrid.box, text: "Short" });
    expect((await astrid.read()).map((l) => l.n)).toEqual([1, 2]);
    // The server has deleted the conversation.
    page.boxes.delete(astrid.box);
    await expect(p.call("reply", { box: astrid.box, text: "Hello?" })).rejects.toThrow("no longer on the page's server");
  });

  it("says why nothing comes in, and forgets nothing that it had", async () => {
    const { page, fetch, overview, p } = await set();
    const astrid = await page.reporter();
    await astrid.report();
    page.instead = () => ({ status: 502, body: "<html>" });
    await fetch();
    expect((await overview()).fetched).toMatchObject({ at: null, error: "The page answered with 502." });
    page.instead = () => ({ status: 200, body: "<html>" });
    await fetch();
    expect((await overview()).fetched!.error).toBe("Something answers at this address, but it isn't the page.");
    // It stops between storing the report and deleting it there.
    page.instead = (r) => (r.method === "DELETE" ? { status: 500, body: "" } : undefined);
    await fetch();
    expect(p.seen.inbox).toHaveLength(1);
    page.instead = undefined;
    await fetch();
    expect(p.seen.inbox).toHaveLength(1);
    expect(page.boxes.get(astrid.box)!.waiting).toEqual([]);
    expect((await overview()).fetched!.error).toBe("");
  });

  it("asks nothing while there is no address", async () => {
    const { p, fetch } = await set({ settings: { address: "" } });
    await fetch();
    expect(p.seen.requests).toEqual([]);
  });

  it("leaves a file on the server that is too large to keep here", async () => {
    const { page, fetch, read, p } = await set();
    const astrid = await page.reporter();
    const id = await astrid.report({}, [{ name: "film.mp4", data: new Uint8Array(26 * 1024 * 1024) }, { name: "a.txt", data: "a" }]);
    await fetch();
    expect(await read(astrid.box)).toMatchObject({ left: true, files: [{ name: "film.mp4", refused: expect.stringContaining("25 MB") }, { name: "a.txt" }] });
    expect(p.seen.files.map((x) => x.name)).toEqual(["a.txt"]);
    // It isn't downloaded over and over, and stays where it is.
    const asked = p.seen.requests.length;
    await fetch();
    expect(p.seen.requests.slice(asked).filter((r) => r.url.includes("/boxes/"))).toEqual([]);
    expect(page.boxes.get(astrid.box)!.waiting).toHaveLength(1);
    await p.call("discard", { box: astrid.box, id });
    expect(page.received).toEqual([id]);
    expect((await read(astrid.box)).left).toBe(false);
    // The server deletes what nobody has fetched for a while.
    await astrid.write("One more", [{ name: "film-2.mp4", data: new Uint8Array(26 * 1024 * 1024) }]);
    await fetch();
    expect((await read(astrid.box)).entries).toMatchObject([{ text: "One more", left: true, files: [{ name: "film-2.mp4" }] }]);
    page.boxes.get(astrid.box)!.waiting = [];
    await fetch();
    expect((await read(astrid.box)).entries).toMatchObject([{ left: false }]);
  });

  it("takes a message that is as large as it can be", async () => {
    const { page, fetch, read } = await set();
    const astrid = await page.reporter();
    const part = 21 * 1024 * 1024;
    await astrid.report({}, ["a", "b", "c"].map((name, i) => ({ name, data: new Uint8Array(part).fill(i + 1) })));
    await fetch();
    expect(await read(astrid.box)).toMatchObject({ left: false, files: [{ size: part }, { size: part }, { size: part }] });
  });

  it("lets nobody hold up the others", async () => {
    const { p, page, fetch, overview, read } = await set();
    const [astrid, bo] = [await page.reporter(), await page.reporter()];
    await astrid.report();
    await bo.report({ title: "Another" });
    await fetch();
    // The first can't have any more evidence here, and somebody works on the other for a very long time.
    p.seen.inbox.splice(p.seen.inbox.findIndex((x) => x.group === astrid.box), 1);
    p.seen.storage.set(`||lock:${bo.box}`, { key: `lock:${bo.box}`, value: "x", finding: null, engagement: null, until: Infinity });
    await bo.write("Hello?");
    await astrid.write("Look at this.", [{ name: "a.txt", data: "a" }]);
    await fetch();
    expect((await read(astrid.box)).entries).toMatchObject([{ text: "Look at this.", left: true, files: [{ name: "a.txt", refused: expect.stringContaining("no such report") }] }]);
    expect((await read(bo.box)).entries).toEqual([]);
    // It is tried again, and nobody has to hear about it before it has failed a few times.
    expect((await overview()).fetched).toMatchObject({ error: "", problems: [] });
    await fetch();
    await fetch();
    expect((await overview()).fetched!.problems).toMatchObject([{ box: bo.box, why: expect.stringContaining("Somebody else is working") }]);
    p.seen.storage.delete(`||lock:${bo.box}`);
    await fetch();
    expect((await read(bo.box)).entries).toMatchObject([{ text: "Hello?" }]);
    expect((await overview()).fetched!.problems).toEqual([]);
  });

  it("has room to answer somebody who never stops writing, and to delete it all", async () => {
    const { p, page, fetch, read } = await set();
    const astrid = await page.reporter();
    await astrid.report({ how: "x".repeat(100_000) });
    await fetch();
    const report = [...p.seen.storage.values()].find((s) => s.key === `report:${astrid.box}`)!.value as { lines: object[] };
    const one = { side: "them", kind: "message", seen: 0, at: "2026-12-01T00:00:00.000Z", parts: 8 };
    for (let n = 2; n < 300; n++) report.lines.push({ ...one, id: crypto.randomUUID(), n });
    await astrid.write("And another thing");
    await fetch();
    expect(((await p.call("overview")) as { fetched: { problems: { why: string }[] } }).fetched.problems).toMatchObject([{ why: expect.stringContaining("as long as Letterbox can keep") }]);
    expect(await p.call("reply", { box: astrid.box, step: "closed", reason: "Enough.", read: 299 })).toMatchObject({ sent: true });
    expect((await read(astrid.box)).open).toBe(false);
    // More than one run can delete.
    await p.call("remove", { box: astrid.box });
    expect([...p.seen.storage.values()].map((s) => s.key).filter((k) => k.startsWith("gone:"))).toHaveLength(1);
    for (let i = 0; i < 6; i++) await fetch();
    expect([...p.seen.storage.values()].filter((s) => s.key.includes(astrid.box))).toEqual([]);
  });

  it("deletes closed reports when it should, here and there", async () => {
    const { p, page, fetch, overview } = await set({ settings: { deleteAfter: 30 } });
    const [astrid, bo] = [await page.reporter(), await page.reporter()];
    await astrid.report();
    await bo.report({ title: "Another" });
    await fetch();
    await p.call("reply", { box: astrid.box, step: "closed", reason: "No." });
    await fetch();
    expect((await overview()).rows).toHaveLength(2);
    // As if it was long ago.
    for (const s of p.seen.storage.values()) if (s.key === `report:${astrid.box}`) for (const l of (s.value as { lines: { at: string }[] }).lines) l.at = "2026-01-01T00:00:00.000Z";
    await fetch();
    expect((await overview()).rows.map((r) => r.box)).toEqual([bo.box]);
    expect([...page.boxes.keys()]).toEqual([bo.box]);
    expect([...p.seen.storage.values()].filter((s) => s.key.includes(astrid.box))).toEqual([]);
    await p.call("remove", { box: bo.box });
    expect((await overview()).rows).toEqual([]);
  });

  it("deletes nothing that nobody has read", async () => {
    const { p, page, fetch, overview } = await set({ settings: { deleteAfter: 30 } });
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    await p.call("reply", { box: astrid.box, step: "fixed" });
    for (const s of p.seen.storage.values()) if (s.key === `report:${astrid.box}`) for (const l of (s.value as { lines: { at: string }[] }).lines) l.at = "2026-01-01T00:00:00.000Z";
    // It can't be read here, and may well say that the fix doesn't work.
    const id = await astrid.send({ kind: "message", from: "Astrid", text: "It still works" }, [], { to: (await publicKeys(await makeKeys())).encryption });
    await fetch();
    expect((await overview()).rows).toHaveLength(1);
    expect(page.boxes.get(astrid.box)!.waiting).toHaveLength(1);
    await p.call("discard", { box: astrid.box, id });
    await fetch();
    expect((await overview()).rows).toEqual([]);
  });
});
