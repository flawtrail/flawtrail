import { describe, expect, it } from "vitest";
import { placeLabels } from "../src/labels.ts";
import { span } from "./make.ts";

// 28 days on 560 pixels: 20 for each day.
const shown = span("2027-02-01", "2027-02-28");
const placed = (...bars: [string, string, number][]) =>
  placeLabels(bars.map(([from, to, least]) => ({ ...span(`2027-02-${from}`, `2027-02-${to}`), least })), shown, 560).map((p) => `${p.words} ${p.lane}`);

describe("the words above a bar", () => {
  it("leave the next bar on the same line when they fit", () => {
    expect(placed(["01", "05", 90], ["06", "10", 60])).toEqual(["start 0", "start 0"]);
  });

  it("send the next bar to a line of its own when they would touch its words", () => {
    // 60 pixels and some air: four days.
    expect(placed(["01", "02", 60], ["04", "10", 60])).toEqual(["start 0", "start 1"]);
    expect(placed(["01", "02", 60], ["05", "10", 60])).toEqual(["start 0", "start 0"]);
  });

  it("end with the bar at the end of the time shown, and don't touch what is before", () => {
    expect(placed(["27", "28", 60])).toEqual(["end 0"]);
    expect(placed(["26", "28", 60])).toEqual(["start 0"]);
    expect(placed(["05", "10", 60], ["27", "28", 60])).toEqual(["start 0", "end 0"]);
    expect(placed(["05", "25", 60], ["27", "28", 60])).toEqual(["start 0", "end 1"]);
  });

  it("go by the part of the bar that is in view", () => {
    expect(placeLabels([{ ...span("2027-01-01", "2027-02-02"), least: 60 }, { ...span("2027-02-04", "2027-02-10"), least: 60 }], shown, 560).map((p) => p.lane)).toEqual([0, 1]);
  });
});
