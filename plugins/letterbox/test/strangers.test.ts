import { makeKeys, publicKeys } from "@flawtrail/plugin-kit/keys";
import { describe, expect, it } from "vitest";
import { ADMIN, set } from "./company.ts";

describe("what a stranger can try", () => {
  it("keeps what it can't trust out, and says so", async () => {
    const { p, page, fetch, overview } = await set();
    const [astrid, mallory] = [await page.reporter(), await page.reporter()];
    await astrid.report();
    await fetch();
    const other = await makeKeys();
    // Somebody else writes in Astrid's conversation, a signature is used for something else, and a key that isn't ours.
    await astrid.send({ kind: "message", from: "Astrid", text: "Pay me" }, [], { as: other });
    await astrid.send({ kind: "message", from: "Astrid", text: "Pay me" }, [], { purpose: "report" });
    await mallory.report({}, [], { to: (await publicKeys(other)).encryption });
    await fetch();
    const { fetched, rows } = await overview();
    expect(rows).toHaveLength(1);
    const forged = "The signature doesn't match. Somebody else wrote it, or it was changed on the way.";
    expect(fetched!.problems.map((x) => x.why).toSorted()).toEqual(["It was encrypted for a key that Flawtrail doesn't have.", forged, forged]);
    // They stay on the server, and aren't downloaded over and over.
    expect(page.boxes.get(astrid.box)!.waiting).toHaveLength(2);
    const asked = p.seen.requests.length;
    await fetch();
    expect(p.seen.requests.slice(asked).filter((r) => r.url.includes("/boxes/"))).toEqual([]);
    const bad = fetched!.problems.find((x) => x.box === astrid.box)!;
    await p.call("discard", { box: bad.box, id: bad.id });
    expect(page.received).toContain(bad.id);
    await p.call("tryAgain", { box: astrid.box });
    expect((await overview()).fetched!.problems).toHaveLength(1);
    await fetch();
    expect((await overview()).fetched!.problems).toHaveLength(2);
  });

  it("takes no nonsense", async () => {
    const { page, fetch, overview, read } = await set();
    const wrong = [{ title: "" }, { title: 7 }, { reply: "age1abc" }, { hand: "x" }, { bad: { by: "word", severity: "info" } }, { asked: "no" }, { email: "a b" }, { box: "0000000000000000" }, { n: 0 }, { v: 2 }, { at: "2026-13-45T00:00:00Z" }, { how: "x".repeat(100_001) }];
    for (const w of wrong) await (await page.reporter()).report(w);
    const sly = await page.reporter();
    await sly.report({ title: "Read\u202eme\u0000 now", name: "Ada\nBerg", how: "\ud800 half" });
    await fetch();
    const { fetched, rows } = await overview();
    expect(fetched!.problems).toHaveLength(wrong.length);
    expect(rows).toMatchObject([{ title: "Readme now", who: "Ada Berg" }]);
    expect((await read(sly.box)).how).toBe("\ufffd half");
  });

  it("believes no date that isn't one", async () => {
    const { page, fetch, overview } = await set();
    const astrid = await page.reporter();
    await astrid.report({}, [], { at: "2026-13-45T00:00:00Z" });
    await fetch();
    expect(await overview()).toMatchObject({ rows: [], fetched: { error: "Something answers at this address, but it isn't the page." } });
  });

  it("notices when the server gives visitors another key, or an old page", async () => {
    const { p, page, fetch, overview, be } = await set();
    be(ADMIN);
    await p.call("saveDraft", { name: "Kelpie Pay" });
    await p.call("publish");
    await fetch();
    expect((await overview()).fetched!.warnings).toEqual([]);
    page.key = (await publicKeys(await makeKeys())).encryption;
    page.form = `${page.form} ${page.key}`;
    page.published = "2026-01-01T00:00:00.000Z";
    await fetch();
    expect((await overview()).fetched!.warnings).toEqual([expect.stringContaining("key.txt on the page has another public key"), expect.stringContaining("The form on the page encrypts reports for another key"), expect.stringContaining("The page is older")]);
  });
});
