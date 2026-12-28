import { everything } from "@flawtrail/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buckets, rangeBounds } from "../server/utils/insights";

afterEach(() => vi.useRealTimers());

describe("insight time buckets", () => {
  it("starts weeks on Monday, like Postgres date_trunc('week')", () => {
    vi.useFakeTimers({ now: new Date("2026-12-17T12:00:00Z") }); // a Thursday
    const weeks = buckets(new Date("2026-11-18T09:00:00Z"), "week"); // a Wednesday
    expect(weeks[0]!.toISOString()).toBe("2026-11-16T00:00:00.000Z");
    expect(weeks.every((d) => d.getUTCDay() === 1)).toBe(true);
    expect(weeks.at(-1)!.toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(weeks).toHaveLength(5);
  });

  it("lists every month up to the current one, so empty months show as zero", () => {
    vi.useFakeTimers({ now: new Date("2026-12-17T12:00:00Z") });
    const months = buckets(new Date("2026-01-01T00:00:00Z"), "month");
    expect(months).toHaveLength(12);
    expect(months.map((d) => d.getUTCMonth())).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it("covers the last twelve calendar months, this one included", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-17T12:00:00Z") });
    const { since, unit } = await rangeBounds("12m", everything);
    expect(unit).toBe("month");
    expect(since.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(buckets(since, unit)).toHaveLength(12);
  });

  it("uses weeks for short ranges", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-17T12:00:00Z") });
    expect((await rangeBounds("30d", everything)).unit).toBe("week");
    expect((await rangeBounds("90d", everything)).unit).toBe("week");
  });
});
