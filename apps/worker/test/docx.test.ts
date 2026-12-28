import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { SAMPLE_META, SAMPLE_REPORT_DATA, build, defaultMeta, parseThemeTokens } from "@flawtrail/core";
import { sniffMime } from "@flawtrail/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadPictures, renderDocx } from "../src/docx";

// The worker makes a Word file from what the web app answers, here a small
// server that only has one report and some files.

const png = (width: number, height: number, more = 0) => {
  const b = Buffer.alloc(33 + more);
  b.write("89504e470d0a1a0a0000000d49484452", 0, "hex");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
};
/** A JPEG as far as its size, with or without what a camera adds. */
const jpeg = (camera: boolean) => Buffer.concat([Buffer.from("ffd8", "hex"), camera ? Buffer.concat([Buffer.from("ffe1000c", "hex"), Buffer.from("Exif\0\0GPS!")]) : Buffer.alloc(0), Buffer.from("ffc0000b0800100020010000", "hex"), Buffer.alloc(20)]);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><image href="/api/assets/small?pt=a&#38;b=1"/><image href="https://evil.example/x.png"/></svg>';

const FILES: Record<string, Buffer | number> = {
  small: png(40, 20),
  huge: png(9000, 5000, 30_000),
  bomb: png(60_000, 60_000),
  heavy: png(100, 100, 4 * 1024 * 1024),
  photo: jpeg(false),
  camera: jpeg(true),
  drawing: Buffer.from(SVG),
  page: Buffer.from("<!DOCTYPE html><script>alert(1)</script>"),
  gone: 404,
  hidden: 403,
  broken: 503,
};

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
  if (pathname === "/api/assets/away") return void res.writeHead(302, { location: "http://evil.example/x.png" }).end();
  const file = FILES[pathname.replace("/api/assets/", "")];
  if (Buffer.isBuffer(file)) return void res.end(file);
  res.writeHead(file ?? 404).end();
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
  it("isn't made when the report may not be read", async () => {
    await expect(renderDocx(origin, "e1", new URLSearchParams({ pt: "other" }))).rejects.toThrow("The report answered 401.");
    await expect(renderDocx(origin, "../assets/small", new URLSearchParams({ pt: "a.b" }))).rejects.toThrow("The report answered 404.");
  });
});

describe("its pictures", () => {
  const load = async (sources: string[]) => {
    const drawn: { src: string; data: Buffer }[] = [];
    const pictures = await loadPictures(sources, origin, async (list) => (drawn.push(...list), new Map(list.map((x) => [x.src, { type: "png" as const, data: png(1, 1), width: 1, height: 1 }]))));
    return { pictures, drawn };
  };

  it("go in as they are when Word can show them", async () => {
    const { pictures, drawn } = await load(["/api/assets/small?pt=x", "/api/assets/photo", `data:image/png;base64,${png(7, 8).toString("base64")}`]);
    expect([...pictures.values()].map(({ type, width, height }) => [type, width, height])).toEqual([["png", 40, 20], ["jpg", 32, 16], ["png", 7, 8]]);
    expect(drawn).toEqual([]);
  });
  it("are drawn again when they may be a photo or have too many pixels, and always when Word can't show them or they say where they were taken", async () => {
    const { drawn, pictures } = await load(["/api/assets/huge", "/api/assets/heavy", "/api/assets/camera", "/api/assets/drawing", "/api/assets/small"]);
    expect(drawn.map((d) => d.src.split("/").at(-1))).toEqual(["huge", "heavy", "camera", "drawing"]);
    expect(pictures.get("/api/assets/small")).toMatchObject({ type: "png", width: 40, height: 20 });
    // An upload in a drawing is written out in it. Anything else stays an address that nothing loads.
    const svg = drawn[3]!.data.toString();
    expect(svg).toContain(`href="data:image/png;base64,${png(40, 20).toString("base64")}"`);
    expect(svg).toContain("https://evil.example/x.png");
  });
  it("keep what they are when Chrome can't make them smaller, but one that says where it was taken never goes in", async () => {
    const pictures = await loadPictures(["/api/assets/heavy", "/api/assets/camera"], origin, async () => new Map());
    expect([...pictures.keys()]).toEqual(["/api/assets/heavy"]);
    const { data, ...heavy } = pictures.get("/api/assets/heavy")!;
    expect(heavy).toEqual({ type: "png", width: 100, height: 100 });
    // Not toEqual: for 4 MB it takes so many seconds that the server here hangs up, and the next test loses its connection.
    expect(Buffer.compare(data, FILES.heavy as Buffer)).toBe(0);
  });
  it("share the room there is, so that a report with many of them can still be kept", async () => {
    const asked: { list: number; pixels: number; small: boolean }[] = [];
    const draw: Parameters<typeof loadPictures>[2] = async (list, pixels, small) => {
      asked.push({ list: list.length, pixels, small });
      return new Map(list.map((x) => [x.src, { type: small ? "jpg" : "png", data: small ? Buffer.alloc(100_000) : png(100, 100, 3 * 1024 * 1024), width: 100, height: 100 }] as const));
    };
    const many = Array.from({ length: 45 }, (_, i) => `/api/assets/heavy?n=${i}`);
    const pictures = await loadPictures([...many, "/api/assets/small"], origin, draw, 10_000_000);
    // Read and drawn in parts. Without loss they wouldn't fit, so then as JPEGs.
    expect(asked.slice(0, 4)).toEqual([...[20, 20, 5].map((list) => ({ list, pixels: 3_700_000, small: false })), { list: 20, pixels: expect.any(Number), small: true }]);
    expect([...pictures.values()].reduce((n, p) => n + p.data.length, 0)).toBeLessThanOrEqual(10_000_000);
    // They keep their place on the page, and a small one stays what it was.
    expect(pictures.get(many[0]!)).toMatchObject({ width: 100, height: 100 });
    expect(pictures.get("/api/assets/small")).toMatchObject({ type: "png", width: 40, height: 20 });
  });
  it("are left out when they are missing, too large to open or something else", async () => {
    const { pictures, drawn } = await load(["/api/assets/gone", "/api/assets/hidden", "/api/assets/bomb", "/api/assets/page", "data:text/html,<b>x</b>"]);
    expect([pictures.size, drawn.length]).toEqual([0, 0]);
  });
  it("only come from the uploads of this server", async () => {
    const { pictures } = await load(["http://evil.example/x.png", "//evil.example/x.png", "/api/print/e1?pt=a.b", "/api/assets/../print/e1?pt=a.b", "/api/auth/logout", "file:///etc/passwd"]);
    expect([pictures.size, asked]).toEqual([0, []]);
    await expect(load(["/api/assets/away"])).rejects.toThrow();
  });
  it("stop the file when the storage doesn't answer, so that it is made again", async () => {
    await expect(load(["/api/assets/small", "/api/assets/broken"])).rejects.toThrow("Not every picture in the report could be read");
  });
});
