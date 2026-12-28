import { describe, expect, it } from "vitest";
import { firstBy, fixedBy, lastDay, promisesOf, updateBy } from "../src/dates.ts";

const none = promisesOf({});
describe("what a page promises", () => {
  it("counts hours, days, weeks and months", () => {
    expect(lastDay("2026-12-28", "24 hours", none)).toBe("2026-12-29");
    expect(lastDay("2026-12-28", "7 days", none)).toBe("2027-01-04");
    expect(lastDay("2026-12-28", "2 weeks", none)).toBe("2027-01-11");
    expect(lastDay("2026-11-30", "3 months", none)).toBe("2027-02-28");
    expect(lastDay("2026-12-28", "The next release", none)).toBeNull();
    expect(lastDay("2026-12-28", undefined, none)).toBeNull();
    expect(lastDay("2026-12-28", { en: "Soon" }, none)).toBeNull();
  });

  it("leaves out weekends, holidays and when everybody is away", () => {
    // 28 December 2026 is a Monday.
    expect(lastDay("2026-12-28", "3 working days", none)).toBe("2026-12-31");
    expect(lastDay("2026-12-31", "1 working day", none)).toBe("2027-01-01");
    expect(lastDay("2026-12-31", "1 working day", promisesOf({ holidays: ["01-01"] }))).toBe("2027-01-04");
    expect(lastDay("2026-12-28", "2 working days", promisesOf({ messages: [{ kind: "away", from: "12-22", until: "01-04" }] }))).toBe("2027-01-06");
    expect(lastDay("2026-12-28", "2 working days", promisesOf({ messages: [{ kind: "news", from: "12-22", until: "01-04" }] }))).toBe("2026-12-30");
    expect(lastDay("2026-12-28", "1 working day", promisesOf({ messages: [{ kind: "away", from: "01-01", until: "12-31" }] }))).toBeTruthy();
  });

  it("knows a promise for each severity, and takes the slowest while nobody has rated it", () => {
    const p = promisesOf({ response: { first: { critical: "24 hours", low: "5 days" }, updates: "2 weeks", fixed: { high: "30 days", low: { en: "Next release" } } } });
    expect(firstBy(p, "2026-12-28", "critical")).toBe("2026-12-29");
    expect(firstBy(p, "2026-12-28", null)).toBe("2027-01-02");
    expect(firstBy(p, "2026-12-28", "high")).toBeNull();
    expect(fixedBy(p, "2026-12-28", "high")).toBe("2027-01-27");
    expect(fixedBy(p, "2026-12-28", "low")).toBeNull();
    expect(fixedBy(p, "2026-12-28", null)).toBeNull();
    expect(updateBy(p, "2026-12-28")).toBe("2027-01-11");
    expect(promisesOf("nonsense")).toEqual({ holidays: [], away: [] });
  });
});
