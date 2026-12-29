import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { SAMPLE_META, SAMPLE_REPORT_DATA, build, defaultMeta, parseThemeTokens } from "@flawtrail/core";
import { sniffMime } from "@flawtrail/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { renderDocx } from "../src/docx";

// The worker makes a Word file from what the web app answers, here a small
// server that only has one report and a picture.

/** As far as its size, 40 by 20. */
const PICTURE = Buffer.from("89504e470d0a1a0a0000000d49484452000000280000001400", "hex");

let origin = "";
let asked: string[] = [];
const { doc, p, h } = build;
const report = {
  content: doc(h(1, "Findings"), p("Something to read"), { type: "figure", attrs: { assetId: "small", alt: "Small", caption: "A picture" } }, { type: "figure", attrs: { assetId: "gone", alt: "Nobody has it", caption: "" } }, { type: "paragraph", content: [{ type: "componentInline", attrs: { name: "date", props: { source: "today", format: "iso" } } }] }),
  meta: defaultMeta(SAMPLE_META),
  data: SAMPLE_REPORT_DATA,
  tokens: parseThemeTokens({}),
  components: [],
  fields: [],
  versions: [{ number: 2, name: "1.1", date: "2026-03-04T10:00:00.000Z", author: "Kari", kind: "delivery", note: "" }],
};

const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  asked.push(req.url!);
  const { pathname, searchParams } = new URL(req.url!, "http://x");
  if (pathname === "/api/print/e1") return void (searchParams.get("pt") === "a.b" ? res.end(JSON.stringify(report)) : res.writeHead(401).end());
  if (pathname === "/api/print/theme/t1") return void res.end(JSON.stringify(report));
  if (pathname === "/api/assets/small") return void res.end(PICTURE);
  res.writeHead(404).end();
});
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => void (asked = []));
afterAll(() => void server.close());

describe("the Word file of a report", () => {
  it("is made from what the print view gets for the same token", async () => {
    const { file } = await renderDocx(origin, "e1", new URLSearchParams({ pt: "a.b", v: "2" }));
    expect(sniffMime(file)).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(asked).toEqual(["/api/print/e1?pt=a.b&v=2", "/api/assets/small?pt=a.b", "/api/assets/gone?pt=a.b"]);
  });
  it("is made of a theme's draft at the address for those", async () => {
    await renderDocx(origin, "t1", new URLSearchParams({ theme: "1", pt: "a.b" }));
    expect(asked[0]).toBe("/api/print/theme/t1?theme=1&pt=a.b");
  });
  it("isn't made when the report may not be read", async () => {
    await expect(renderDocx(origin, "e1", new URLSearchParams({ pt: "other" }))).rejects.toThrow("The report answered 401.");
    await expect(renderDocx(origin, "../assets/small", new URLSearchParams({ pt: "a.b" }))).rejects.toThrow("The report answered 404.");
  });
});
