import { describe, expect, it } from "vitest";
import { asksVersion, readRanges, readSearch, readSoftware, softwareFits, versionFits, writeFilter, writeRanges, writeSoftware, type Bounds } from "../src/inventory";

const bounds = (said: string): Bounds => readSoftware(`x${said}`)!.bounds;

describe("versions", () => {
  it.each([
    // Numbers, not text.
    ["1.9", "<1.25", "yes"],
    ["1.25.4", "<1.25.4", "no"],
    ["1.25.3", "<1.25.4", "yes"],
    ["1.25.0", "=1.25", "yes"],
    ["10.0.17763", ">=10.0.17134<10.0.19041", "yes"],
    ["v1.25.3", "<=1.25.3", "yes"],
    ["2:1.25.3", "<=1.25.3", "yes"],
    // Both ends.
    ["1.3.8", ">=1.3.9<=1.25.3", "no"],
    ["1.3.9", ">=1.3.9<=1.25.3", "yes"],
    ["1.25.3", ">1.3.9<1.25.3", "no"],
    // The make of a package is the same version, until somebody asks for one of them.
    ["1.25.4-r2", "<1.25.4", "no"],
    ["1.25.4-r2", "<=1.25.4", "yes"],
    ["1.25.4-r1", "<1.25.4-r2", "yes"],
    ["1.25.4", "<1.25.4-r2", "unsure"],
    ["2.4.62-1~deb12u2", "<2.4.62-1~deb12u3", "yes"],
    ["2.4.62-1.el9", "<2.4.62-1~deb12u3", "unsure"],
    ["9.6p1", "<=9.6", "yes"],
    ["9.6p1", "<9.6", "no"],
    ["9.9p1 Debian-3", "<9.9p2", "yes"],
    ["9.9", "<9.9p2", "unsure"],
    ["1.8.0_202", "<1.8.0_211", "yes"],
    ["15.2(4)M3", "<15.2(7)E", "yes"],
    ["22.7R2.4", "<22.7R2.5", "yes"],
    // A letter comes after, and what isn't finished before.
    ["1.1.1k", "<1.1.1l", "yes"],
    ["1.1.1", "<1.1.1l", "yes"],
    ["1.0.2zg", ">1.0.2k", "yes"],
    ["1.1.1k-fips", "<=1.1.1", "no"],
    ["1.26.0-rc1", "<1.26.0", "yes"],
    ["1.26.0-beta2", "<1.26.0-rc1", "yes"],
    ["10.1.0-M3", "<10.1.0-M16", "yes"],
    ["1.26.0", "<1.26.0-rc1", "no"],
    // Too little to say, and enough.
    ["2.4.x", "<2.4.60", "unsure"],
    ["2.4", "<2.4.60", "unsure"],
    ["2.4.x", "<2.5", "yes"],
    ["2.4", "<2.5", "yes"],
    ["2.4.x", ">=2.4", "yes"],
    ["2.4.x", "<2.4", "no"],
    ["1.25", ">=1.25.1<1.25.4", "unsure"],
    ["1.26", ">=1.25.1<1.25.4", "no"],
    // All of 2.4, whatever comes after it.
    ["2.4.62", "=2.4.x", "yes"],
    ["2.4", "=2.4.x", "yes"],
    ["2", "=2.4.x", "unsure"],
    ["2.4.62", "<=2.4.x", "yes"],
    ["2.5.0", "<=2.4.x", "no"],
    ["2.4.62", ">2.4.x", "no"],
    ["2.4.62", "<2.4.x", "no"],
    // Nobody knows.
    ["", "<2", "unsure"],
    ["unknown", "<2", "unsure"],
    ["3.X - 4.X", "<4.5", "unsure"],
    ["9.0 or later", ">=9.0", "unsure"],
    // MySQL's own number stands first.
    ["5.5.5-10.3.39-MariaDB", "<10", "no"],
    ["for_Windows_7.7", "<8.1", "yes"],
  ] as const)("%s and %s: %s", (version, said, fits) => expect(versionFits(version, bounds(said))).toBe(fits));

  it("are read behind a product, and written again", () => {
    for (const said of ["nginx<1.25.4", "nginx>=1.3.9<1.25.4", "Apache httpd=2.4.x", "nginx<1.25.4?", "nginx?", "*<2"]) {
      expect(asksVersion(said), said).toBe(true);
      expect(writeSoftware(readSoftware(said)!), said).toBe(said);
    }
    expect(readSoftware("nginx >= 1.3.9 < 1.25.4 ?")).toEqual({ product: "nginx", bounds: [{ sign: ">=", version: "1.3.9" }, { sign: "<", version: "1.25.4" }], unsure: true });
    for (const said of ["nginx", "nginx 1.2*", "Node.js 20"]) expect(asksVersion(said), said).toBe(false);
    for (const said of ["nginx<", "<1.25", "nginx<latest", "nginx<1.2>", "?"]) expect(readSoftware(said), said).toBeNull();
  });

  it("stand in the search like any other value", () => {
    const said = 'software:nginx>=1.24<1.24.1,nginx>=1.25<1.25.4,"Apache httpd<2.4.60" -software:nginx?';
    const { filters } = readSearch(said);
    expect(filters.software).toEqual(["nginx>=1.24<1.24.1", "nginx>=1.25<1.25.4", "Apache httpd<2.4.60", "!nginx?"]);
    expect(writeFilter("software", filters.software!)).toBe(said);
  });

  it("fit a product by a part of its name, also when the version stands in it", () => {
    const fits = (said: string, product: string, version = "") => softwareFits(readSoftware(said)!, { product, version });
    expect(fits("httpd<2.4.60", "Apache httpd", "2.4.58")).toBe(true);
    expect(fits("nginx<1.25.4", "OpenResty", "1.21")).toBe(false);
    expect(fits("nginx<1.25.4", "nginx/1.18.0")).toBe(true);
    expect(fits("FortiOS>=7.2<7.2.6", "FortiOS 7.2.5")).toBe(true);
    expect(fits("Windows Server<2022", "Windows Server 2019")).toBe(true);
    // Nobody can tell: only when somebody asks for those.
    expect([fits("nginx<1.25.4", "nginx"), fits("nginx<1.25.4?", "nginx"), fits("nginx?", "nginx"), fits("nginx?", "nginx", "1.25.3"), fits("nginx<1.25.4?", "nginx", "1.25.3")]).toEqual([false, true, true, false, false]);
  });
});

describe("the versions of an advisory", () => {
  it.each([
    ["1.3.9 - 1.25.3", "1.3.9 - 1.25.3"],
    ["1.3.9-1.25.3", "1.3.9 - 1.25.3"],
    ["from 1.3.9 to 1.25.3", "1.3.9 - 1.25.3"],
    ["1.3.9 through 1.25.3", "1.3.9 - 1.25.3"],
    ["versions 1.x before 1.25.4", ">= 1.x < 1.25.4"],
    [">= 1.3.9, < 1.25.4", ">= 1.3.9 < 1.25.4"],
    [">=1.24.0 <1.24.1, >=1.25.0 <1.25.4", ">= 1.24.0 < 1.24.1, >= 1.25.0 < 1.25.4"],
    ["prior to 9.8p1", "< 9.8p1"],
    ["≤ 2.4.59", "<= 2.4.59"],
    ["8.5p1 - 9.7p1", "8.5p1 - 9.7p1"],
    ["1.25.3 and earlier", "<= 1.25.3"],
    ["up to and including 1.25.3", "<= 1.25.3"],
    ["1.24.0, 1.24.1 and 1.25.x", "1.24.0, 1.24.1, 1.25.x"],
    ["7.0 or later", ">= 7.0"],
    ["fra 1.3.9 til 1.25.3", "1.3.9 - 1.25.3"],
    ["før 1.25.4; 1.26.0", "< 1.25.4, 1.26.0"],
    ["1.25.3 og eldre", "<= 1.25.3"],
    ["2.4.62-1~deb12u2", "2.4.62-1~deb12u2"],
    ["", ""],
  ])("%s", (said, written) => {
    const read = readRanges(said);
    expect(read && writeRanges(read)).toBe(written);
    expect(readRanges(written)).toEqual(read);
  });

  it("aren't guessed", () => {
    for (const said of ["all supported versions", "latest", "1.25.3 with HTTP/3", "before", "< ", "nginx 1.25"]) expect(readRanges(said), said).toBeNull();
  });
});
