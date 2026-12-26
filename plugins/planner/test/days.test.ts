import { afterEach, describe, expect, it } from "vitest";
import { isoDay, monday, monthsIn, spanText, toDay, today, touches, weekday } from "../src/days.ts";
import { d, span } from "./make.ts";

describe("reading days", () => {
  it("takes a date and an ISO time, and nothing else", () => {
    expect(toDay("1970-01-01")).toBe(0);
    expect(toDay("2027-01-12T00:00:00.000Z")).toBe(d("2027-01-12"));
    expect(toDay("2027-01-12T23:59:59Z")).toBe(d("2027-01-12"));
    for (const nonsense of [null, undefined, "", "tomorrow", "2027-1-2", "2027-02-30", "2027-13-01", "2027-02-29", "12 January 2027", 20465, {}, ["2027-01-12"]]) expect(toDay(nonsense)).toBeNull();
  });

  it("counts across months, years, leap days and daylight saving", () => {
    const days = (from: string, to: string) => d(to) - d(from) + 1;
    expect(days("2027-01-12", "2027-01-12")).toBe(1);
    expect(days("2026-12-28", "2027-01-08")).toBe(12);
    expect(days("2028-02-28", "2028-03-01")).toBe(3);
    expect(days("2027-02-28", "2027-03-01")).toBe(2);
    // The clock changes on 28 March and 31 October 2027 in Europe.
    expect(days("2027-03-22", "2027-04-04")).toBe(14);
    expect(days("2027-10-25", "2027-11-07")).toBe(14);
    expect(isoDay(d("2027-03-28") + 1)).toBe("2027-03-29");
  });
});

describe("where people are", () => {
  const { TZ } = process.env;
  afterEach(() => {
    if (TZ === undefined) delete process.env.TZ;
    else process.env.TZ = TZ;
  });

  it.each(["Pacific/Kiritimati", "America/Los_Angeles", "Europe/Oslo"])("doesn't move a day in %s", (zone) => {
    process.env.TZ = zone;
    expect(isoDay(toDay("2027-03-28T00:00:00.000Z")!)).toBe("2027-03-28");
    // Just after midnight and just before it, on the day the clock changes.
    expect(isoDay(today(new Date(2027, 2, 28, 0, 5)))).toBe("2027-03-28");
    expect(isoDay(today(new Date(2027, 2, 28, 23, 55)))).toBe("2027-03-28");
  });
});

describe("weeks and months", () => {
  it("starts a week on Monday, also before 1970", () => {
    expect(["2027-01-04", "2027-01-08", "2027-01-10", "1969-12-29"].map((t) => weekday(d(t)))).toEqual([0, 4, 6, 0]);
    expect(isoDay(monday(d("2027-01-03")))).toBe("2026-12-28");
    expect(isoDay(monday(d("2027-01-04")))).toBe("2027-01-04");
  });

  it("cuts months off at the ends", () => {
    expect(monthsIn(span("2026-12-14", "2027-02-03")).map((m) => [m.name, m.year, isoDay(m.from), isoDay(m.to)])).toEqual([
      ["December", 2026, "2026-12-14", "2026-12-31"],
      ["January", 2027, "2027-01-01", "2027-01-31"],
      ["February", 2027, "2027-02-01", "2027-02-03"],
    ]);
  });
});

it("knows when two spans share a day", () => {
  expect(touches(span("2027-01-04", "2027-01-08"), span("2027-01-08", "2027-01-12"))).toBe(true);
  expect(touches(span("2027-01-04", "2027-01-08"), span("2027-01-09", "2027-01-12"))).toBe(false);
});

it("writes a span the short way, with the year when it could be misread", () => {
  const now = d("2026-12-24");
  expect(spanText(span("2027-01-12", "2027-01-16"), now)).toBe("12–16 January");
  expect(spanText(span("2027-01-12", "2027-01-12"), now)).toBe("12 January");
  expect(spanText(span("2027-01-28", "2027-02-03"), now)).toBe("28 January – 3 February");
  expect(spanText(span("2026-12-29", "2027-01-08"), now)).toBe("29 December – 8 January");
  expect(spanText(span("2028-01-12", "2028-01-16"), now)).toBe("12–16 January 2028");
  expect(spanText(span("2026-12-14", "2027-03-14"))).toBe("14 December 2026 – 14 March 2027");
  // The same month a year later isn't the same month.
  expect(spanText(span("2027-01-12", "2028-01-16"))).toBe("12 January 2027 – 16 January 2028");
});
