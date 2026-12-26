import { describe, expect, it } from "vitest";
import { isoDay } from "../src/days.ts";
import { lanes, overlaps } from "../src/overlap.ts";
import { span } from "./make.ts";

const found = (...spans: [string, string][]) => overlaps(spans.map(([from, to], i) => ({ ...span(`2027-01-${from}`, `2027-01-${to}`), name: "ABCDE"[i] }))).map((o) => `${isoDay(o.from).slice(8)}-${isoDay(o.to).slice(8)} ${o.spans.map((s) => s.name).join("")} ${o.most}`);

describe("overlaps", () => {
  it("finds the days two spans share, the last one included", () => {
    expect(found(["04", "15"], ["12", "22"])).toEqual(["12-15 AB 2"]);
    expect(found(["04", "15"], ["15", "22"])).toEqual(["15-15 AB 2"]);
    expect(found(["04", "15"], ["04", "15"])).toEqual(["04-15 AB 2"]);
    expect(found(["04", "22"], ["12", "12"])).toEqual(["12-12 AB 2"]);
  });

  it("leaves out spans that only touch", () => {
    expect(found(["04", "15"], ["16", "22"])).toEqual([]);
    expect(found(["04", "15"])).toEqual([]);
    expect(found()).toEqual([]);
  });

  it("counts three at once, and keeps days in a row together", () => {
    expect(found(["01", "20"], ["05", "15"], ["08", "09"])).toEqual(["05-15 ABC 3"]);
    // First A and B, from the next day B and C.
    expect(found(["01", "10"], ["05", "20"], ["11", "15"])).toEqual(["05-15 ABC 2"]);
  });

  it("keeps apart what has a free day between", () => {
    expect(found(["01", "20"], ["02", "03"], ["05", "06"])).toEqual(["02-03 AB 2", "05-06 AC 2"]);
  });

  it("lists them by their first day, whatever the order", () => {
    expect(found(["12", "22"], ["04", "15"])).toEqual(["12-15 BA 2"]);
  });
});

describe("lanes", () => {
  const spans = [span("2027-01-04", "2027-01-15"), span("2027-01-12", "2027-01-22"), span("2027-01-16", "2027-01-20"), span("2027-01-15", "2027-01-15"), span("2027-02-01", "2027-02-05")];

  it("puts each on the first line with room", () => {
    // The third starts the day after the first ends. The fourth meets the first two.
    expect(lanes(spans)).toEqual([0, 1, 0, 2, 0]);
    expect(lanes([])).toEqual([]);
  });
});
