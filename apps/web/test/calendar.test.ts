import { describe, expect, it } from "vitest";
import { addDays, addMonths, monthDays, quickRanges, validDay } from "../../../packages/ui/src/calendar";

describe("date-only calendar", () => {
  it("rejects impossible dates and validates leap days", () => {
    expect(validDay("2028-02-29")).toBe(true);
    for (const key of ["", "2027-02-29", "2026-04-31", "2026-1-01", "0000-01-01", "2026-01-01Z"]) {
      expect(validDay(key)).toBe(false);
    }
  });

  it("clamps month changes and keeps Monday first across a year boundary", () => {
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2028-02-29", -12)).toBe("2027-02-28");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    const days = monthDays("2027-01-09");
    expect(days).toHaveLength(42);
    expect(days[0]).toBe("2026-12-28");
    expect(days.at(-1)).toBe("2027-02-07");
  });

  it("counts both endpoints and distinguishes the previous month from 30 days", () => {
    expect(quickRanges("2028-03-01")).toEqual([
      { label: "Today", start: "2028-03-01", end: "2028-03-01" },
      { label: "Yesterday", start: "2028-02-29", end: "2028-02-29" },
      { label: "Last 7 days", start: "2028-02-24", end: "2028-03-01" },
      { label: "Last 30 days", start: "2028-02-01", end: "2028-03-01" },
      { label: "This month", start: "2028-03-01", end: "2028-03-01" },
      { label: "Last month", start: "2028-02-01", end: "2028-02-29" },
    ]);
  });
});
