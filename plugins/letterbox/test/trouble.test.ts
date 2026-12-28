import { describe, expect, it } from "vitest";
import { set } from "./company.ts";

describe("when something is down", () => {
  it("keeps a reply that didn't arrive and sends it again, as it was", async () => {
    const { p, page, fetch, overview, read } = await set();
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    page.instead = (r) => (r.method === "POST" ? { status: 503, body: "" } : undefined);
    expect(await p.call("reply", { box: astrid.box, text: "One" })).toEqual({ sent: false });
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
    page.instead = (r) => (r.method === "POST" ? { status: 503, body: "" } : undefined);
    await p.call("reply", { box: astrid.box, step: "confirmed" });
    await p.call("reply", { box: astrid.box, text: "Two" });
    page.instead = (r) => (r.method === "POST" ? { status: 400, body: { message: "No." } } : undefined);
    await fetch();
    const { entries, told } = await read(astrid.box);
    expect(entries).toMatchObject([{ waits: "No.", refused: true }, { text: "Two", refused: false }]);
    expect(told).toEqual({ step: "confirmed" });
    await p.call("dontSend", { box: astrid.box, id: entries[0]!.id });
    expect((await read(astrid.box)).told).toEqual({});
    page.instead = undefined;
    await fetch();
    expect(await astrid.read()).toMatchObject([{ kind: "message", n: 1, text: "Two" }]);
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
    expect(await read(astrid.box)).toMatchObject({ onServer: true, files: [{ name: "film.mp4", refused: expect.stringContaining("25 MB") }, { name: "a.txt" }] });
    expect(p.seen.files.map((x) => x.name)).toEqual(["a.txt"]);
    expect(page.boxes.get(astrid.box)!.waiting).toHaveLength(1);
    await fetch();
    await p.call("discard", { box: astrid.box, id });
    expect(page.received).toEqual([id]);
    expect((await read(astrid.box)).onServer).toBe(false);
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
});
