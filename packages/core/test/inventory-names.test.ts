import { describe, expect, it } from "vitest";
import { countriesCalled, countryName, countryNames } from "../src/inventory/countries.ts";
import { isCounted } from "../src/inventory/domains.ts";

describe("a name that a hosting company gives by counting", () => {
  it("has the address in it, in any order, or a long number", () => {
    for (const name of ["203-0-113-14.harbour.example", "14.113.0.203.harbour.example", "static.203.0.113.14.clients.harbour.example", "ec2-203-0-113-14.north.harbour.example", "cb00710e.harbour.example", "vps1040216.harbour.example"])
      expect(isCounted(name, "203.0.113.14"), name).toBe(true);
  });
  it("isn't one that somebody chose, though it has a number in it", () => {
    for (const name of ["web-01.aster.example", "aster.example", "db2.eu-north-1.aster.example", "mail14.aster.example", "node-113.aster.example"]) expect(isCounted(name, "203.0.113.14"), name).toBe(false);
  });
  it("is judged by its own part, not by the company's domain", () => {
    expect(isCounted("www.123456789.example", "203.0.113.14")).toBe(false);
  });
});

describe("a country", () => {
  it("is called by its name in the reader's language", () => {
    expect(countryName("NO", "en")).toBe("Norway");
    expect(countryName("de", "nb")).toBe("Tyskland");
    // What isn't a code stays as it is.
    expect(countryName("Atlantis", "en")).toBe("Atlantis");
    expect(countryName("ZZZ", "en")).toBe("ZZZ");
  });
  it("has its place in the alphabet of that language", () => {
    const at = (locale: string, code: string) => { const { codes, names } = countryNames(locale); return names[codes.indexOf(code)]; };
    expect([at("en", "DE"), at("nb", "DE"), at("en", "NO")]).toEqual(["germany", "tyskland", "norway"]);
    // Two letters that no country has aren't among them.
    expect(countryNames("en").codes).not.toContain("QQ");
  });
  it("is found by its name, in any of the languages, and by the beginning of it", () => {
    expect(countriesCalled("norway", ["en", "nb"])).toEqual(["NO"]);
    expect(countriesCalled("Tyskland", ["en", "nb"])).toContain("DE");
    expect(countriesCalled("Swe", ["en"])).toEqual(["SE"]);
    // The whole name wins: Niger isn't Nigeria as well.
    expect(countriesCalled("Niger", ["en"])).toEqual(["NE"]);
    expect(countriesCalled("no", ["en"])).toEqual([]);
    expect(countriesCalled("aster", ["en"])).toEqual([]);
  });
});
