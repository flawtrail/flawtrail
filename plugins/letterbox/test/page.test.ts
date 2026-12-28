import { describe, expect, it } from "vitest";
import type { Setup } from "../src/server.ts";
import { ADMIN, set } from "./company.ts";
import { ADDRESS } from "./site.ts";

describe("the page", () => {
  it("is kept as a draft, shown, and signed when it is published", async () => {
    const { p, page, be } = await set();
    be(ADMIN);
    const setup = () => p.call("setup") as Promise<Setup>;
    expect(await setup()).toMatchObject({ address: ADDRESS, owner: page.owner, page: null, publishedAt: null, changed: false });
    await expect(p.call("publish")).rejects.toThrow("There is no page yet.");
    const long = "\ud83d\ude00".repeat(40_000);
    await p.call("saveDraft", { name: "Kelpie Pay", languages: ["en"], front: { text: long }, holidays: null });
    await p.call("addFile", { name: "logo.svg", data: Buffer.from("<svg/>").toString("base64") });
    await expect(p.call("addFile", { name: "x.html", data: "" })).rejects.toThrow("can't be used on the page");
    expect(await p.call("preview", { page: "policy", language: "en" })).toContain("<h1>");
    expect(page.previews[0]).toMatchObject({ letter: { v: 1, address: ADDRESS, show: { page: "policy", language: "en" } }, files: [{ name: "page.yaml" }, { name: "logo.svg", type: "image/svg+xml" }] });
    expect(JSON.parse(page.previews[0]!.files[0]!.data.toString())).toEqual({ name: "Kelpie Pay", languages: ["en"], front: { text: long }, address: ADDRESS });
    expect(await setup()).toMatchObject({ changed: true, publishedAt: null });
    await p.call("publish");
    expect(await setup()).toMatchObject({ changed: false, oldKey: false, publishedAt: page.published, files: [{ name: "logo.svg", size: 6 }] });
    expect(p.seen.started).toEqual(["fetch"]);
    await p.call("removeFile", { name: "logo.svg" });
    expect(await setup()).toMatchObject({ changed: true, files: [] });
  });

  it("passes on what is wrong with it", async () => {
    const { p, be } = await set();
    be(ADMIN);
    await p.call("saveDraft", { name: "Kelpie Pay", nonsense: 1 });
    await expect(p.call("preview", {})).rejects.toThrow("page.yaml, line 3: nonsense isn't a setting.");
    await expect(p.call("publish")).rejects.toThrow("page.yaml, line 3");
  });

  it("is read from a page.yaml, and from the server", async () => {
    const { p, page, be } = await set();
    be(ADMIN);
    expect(await p.call("takePublished")).toEqual({ found: false, page: null });
    expect(await p.call("readYaml", { yaml: "name: Kelpie Pay\n" })).toMatchObject({ name: "Kelpie Pay" });
    await p.call("addFile", { name: "logo.svg", data: Buffer.from("<svg/>").toString("base64") });
    await p.call("publish");
    await p.call("removeFile", { name: "logo.svg" });
    await p.call("saveDraft", { name: "Something else" });
    expect(await p.call("takePublished")).toMatchObject({ found: true, page: { name: "Kelpie Pay" } });
    expect(await p.call("setup")).toMatchObject({ changed: false, files: [{ name: "logo.svg" }] });
    page.sent = Buffer.concat([Buffer.alloc(64), Buffer.from(page.sent!).subarray(64)]);
    await expect(p.call("takePublished")).rejects.toThrow("isn't signed with your key");
  });
});
