import { describe, expect, it, vi } from "vitest";
import { filesProblem, mainColors, pagesFrom, pictureCount, placePictures, type DesignFile, type DesignUpload } from "../app/utils/design-files";

const file = (over: Partial<DesignFile>): DesignFile => ({ id: 1, name: "a.png", file: new File([], "a.png"), preview: "", pages: null, range: "", ...over });

describe("which pages to send", () => {
  it("reads numbers and ranges, once each and in order", () => {
    expect(pagesFrom("8, 1-3; 2", 10)).toEqual([1, 2, 3, 8]);
    expect(pagesFrom(" 4 – 5 ", 5)).toEqual([4, 5]);
  });
  it.each(["", "0", "3-1", "1-11", "a", "1,", "1-999999999"])("refuses %j", (range) => {
    expect(pagesFrom(range, 10)).toBeNull();
  });
  it("counts pictures and pages together, and says what is wrong", () => {
    const pdf = file({ name: "b.pdf", pages: 30, range: "1-6" });
    expect(pictureCount([file({}), pdf])).toBe(7);
    expect(filesProblem([file({}), pdf])).toBe("");
    expect(filesProblem([pdf, { ...pdf, range: "7-9" }])).toContain("9 pictures and pages");
    expect(filesProblem([{ ...pdf, range: "40" }])).toContain("It has 30");
  });
});

describe("the main colours", () => {
  const paint = (...areas: [size: number, r: number, g: number, b: number, a?: number][]) => areas.flatMap(([n, r, g, b, a = 255]) => Array.from({ length: n }, () => [r, g, b, a]).flat());
  it("gives exact colours, the largest area first", () => {
    expect(mainColors(paint([700, 255, 255, 255], [200, 11, 61, 46], [100, 201, 162, 39]))).toEqual(["#ffffff", "#0b3d2e", "#c9a227"]);
  });
  it("ignores what is see-through, specks and near copies", () => {
    expect(mainColors(paint([5000, 0, 0, 0, 0], [2000, 11, 61, 46], [300, 14, 64, 50], [1, 255, 0, 0]))).toEqual(["#0b3d2e"]);
  });
  it("leaves room for colours among the greys of letters", () => {
    const greys = [0, 40, 80, 120, 160, 200, 255].map((v) => [500, v, v, v] as [number, number, number, number]);
    const found = mainColors(paint(...greys, [20, 200, 30, 60]));
    expect(found).toHaveLength(4);
    expect(found).toContain("#c81e3c");
  });
  it("finds nothing in an empty picture", () => {
    expect(mainColors([])).toEqual([]);
  });
});

describe("pictures a proposal uses", () => {
  const upload = (name: string, page: number | null = null): DesignUpload => ({ name, page, colors: [], image: "", file: page ? null : new File([name], name) });
  it("uploads only those, and leaves code alone", async () => {
    const uploadAsset = vi.fn(async (f: File) => ({ id: `id-of-${f.name}` }));
    vi.stubGlobal("uploadAsset", uploadAsset);
    const code = 'Say "attachment-1"';
    const proposal = { identity: { logo: { assetId: "attachment-1" }, logoInverse: null }, settings: { photo: "attachment-1" }, code: { styles: code }, note: "attachment-2" };
    expect(await placePictures(proposal, [upload("logo.svg"), upload("b.pdf", 1), upload("example.png")])).toEqual({ identity: { logo: { assetId: "id-of-logo.svg" }, logoInverse: null }, settings: { photo: "id-of-logo.svg" }, code: { styles: code }, note: "attachment-2" });
    expect(uploadAsset).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
