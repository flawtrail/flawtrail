import { expect, it } from "vitest";
import { awayProblem, awayText, awayTitle, joinAway, type Away, type AwayKind } from "../src/away";

const away = (span: string, kind: AwayKind = "holiday", name = ""): Away => ({ kind, name, start: span.split("/")[0]!, end: span.split("/")[1]! });

it("joins what overlaps or follows each other", () => {
  expect(joinAway([away("2027-07-12/2027-07-16"), away("2027-07-05/2027-07-11")])).toEqual([away("2027-07-05/2027-07-16")]);
  expect(joinAway([away("2027-07-05/2027-07-23"), away("2027-07-07/2027-07-08"), away("2027-07-20/2027-07-30")])).toEqual([away("2027-07-05/2027-07-30")]);
  // Over the end of a year, and in the night the clocks change.
  expect(joinAway([away("2027-12-24/2027-12-31"), away("2028-01-01/2028-01-02")])).toEqual([away("2027-12-24/2028-01-02")]);
  expect(joinAway([away("2027-03-26/2027-03-28"), away("2027-03-29/2027-03-30")])).toEqual([away("2027-03-26/2027-03-30")]);
});
it("keeps apart what has a day between or is something else", () => {
  const apart = [away("2027-07-05/2027-07-06"), away("2027-07-08/2027-07-09")];
  expect(joinAway(apart)).toEqual(apart);
  // A conference in the middle of a holiday, and two in the same week.
  const august = [away("2027-08-01/2027-08-07"), away("2027-08-03/2027-08-05", "conference", "Black Hat"), away("2027-08-05/2027-08-08", "conference", "DEF CON"), away("2027-08-08/2027-08-10")];
  expect(joinAway(august)).toEqual([away("2027-08-01/2027-08-10"), august[1], august[2]]);
  expect(joinAway([])).toEqual([]);
});
it("says what is wrong", () => {
  expect([away("2027-07-05/2027-07-05"), away("2027-01-01/2028-01-01"), away("2027-08-05/2027-08-08", "conference", "DEF CON")].map(awayProblem)).toEqual(["", "", ""]);
  expect(awayProblem(away("2027-07-05/2027-07-04"))).toBe("It ends before it starts.");
  expect(awayProblem(away("2027-01-01/2028-01-02"))).toBe("It can be a year at most.");
  // A holiday has no name, so nobody can write down a reason with it.
  expect(awayProblem(away("2027-07-05/2027-07-09", "holiday", "Surgery"))).toBe("Only a conference or training has a name.");
});
it("has words for each", () => {
  const all = [away("/"), away("/", "conference", "DEF CON"), away("/", "conference"), away("/", "training"), away("/", "training", "SEC560")];
  expect(all.map(awayTitle)).toEqual(["Holiday", "DEF CON", "Conference", "Training", "SEC560"]);
  expect(all.map(awayText)).toEqual(["on holiday", "at DEF CON", "at a conference", "in training", "at SEC560"]);
});
