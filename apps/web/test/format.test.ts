import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { displayFieldValue, formatDocDate } from "@flawtrail/core";
import { dayEdge, daysFrom, dayKey, formatDate, formatDates, formatTime, fullDate, partOfDay, timeAgo } from "../app/utils/format";

// format.ts reads a clock that Nuxt shares between server and browser
// (useState). Outside Nuxt there is no app, and the real time applies.
let clock: { now: number; tz: string | undefined } | null = null;
beforeEach(() => {
  clock = null;
  vi.stubGlobal("tryUseNuxtApp", () => (clock ? {} : null));
  vi.stubGlobal("useState", () => ref(clock));
});
afterEach(() => vi.unstubAllGlobals());

const NOW = Date.parse("2026-12-17T21:30:00Z");

describe("dates for people", () => {
  it("says how long ago, relative to the shared clock", () => {
    clock = { now: NOW, tz: "Europe/Oslo" };
    expect(timeAgo(new Date(NOW - 20_000))).toBe("just now");
    expect(timeAgo(new Date(NOW - 5 * 60_000))).toBe("5 min ago");
    expect(timeAgo(new Date(NOW - 3 * 3_600_000))).toBe("3 h ago");
    expect(timeAgo(new Date(NOW - 30 * 3_600_000))).toBe("yesterday");
    expect(timeAgo("2026-11-03T10:00:00Z")).toBe("3 Nov");
    expect(timeAgo("2025-11-03T10:00:00Z")).toBe("3 Nov 2025");
  });

  it("formats in the reader's time zone, not the server's", () => {
    clock = { now: NOW, tz: "Europe/Oslo" };
    expect(formatTime("2026-12-17T21:30:00Z")).toBe("22:30");
    expect(dayKey("2026-12-17T23:30:00Z")).toBe("2026-12-18");
    expect(fullDate("2026-12-17T23:30:00Z")).toBe("18 December 2026 at 00:30");
    clock = { now: NOW, tz: "America/New_York" };
    expect(formatTime("2026-12-17T21:30:00Z")).toBe("16:30");
    expect(dayKey("2026-12-17T03:30:00Z")).toBe("2026-12-16");
  });

  it("knows when a day begins and ends for the reader, also when the clocks change", () => {
    clock = { now: NOW, tz: "Europe/Oslo" };
    expect(dayEdge("2026-12-17", "start")?.toISOString()).toBe("2026-12-16T23:00:00.000Z");
    expect(dayEdge("2026-12-17", "end")?.toISOString()).toBe("2026-12-17T22:59:59.999Z");
    // 23 hours in March, 25 in October.
    expect(dayEdge("2026-03-29", "start")?.toISOString()).toBe("2026-03-28T23:00:00.000Z");
    expect(dayEdge("2026-03-29", "end")?.toISOString()).toBe("2026-03-29T21:59:59.999Z");
    expect(dayEdge("2026-10-25", "start")?.toISOString()).toBe("2026-10-24T22:00:00.000Z");
    expect(dayEdge("2026-10-25", "end")?.toISOString()).toBe("2026-10-25T22:59:59.999Z");
    expect(dayEdge("2026-12-17", "start", "America/New_York")?.toISOString()).toBe("2026-12-17T05:00:00.000Z");
    expect(dayEdge("2026-12-17", "end", "Pacific/Auckland")?.toISOString()).toBe("2026-12-17T10:59:59.999Z");
    for (const no of ["", "yesterday", "2026-13-45"]) expect(dayEdge(no, "start")).toBeNull();
  });

  it("counts calendar days, not 24-hour periods", () => {
    clock = { now: NOW, tz: "Europe/Oslo" }; // 22:30 in Oslo
    expect(daysFrom("2026-12-17T23:30:00Z")).toBe(1); // 00:30 tomorrow
    expect(daysFrom("2026-12-17T06:00:00Z")).toBe(0);
    expect(daysFrom("2026-12-16T22:59:00Z")).toBe(-1);
  });

  it.each(["America/Los_Angeles", "Pacific/Auckland", "UTC"])("a day somebody picked is that day in %s too", (tz) => {
    clock = { now: NOW, tz };
    vi.stubEnv("TZ", tz);
    const day = "2026-12-01T00:00:00.000Z";
    expect(dayKey(day)).toBe("2026-12-01");
    expect(formatDate(day, { day: "numeric", month: "short" })).toBe("1 Dec");
    expect(fullDate(day)).toBe("1 December 2026");
    // In a report, an email and a custom field, which are written on the server.
    expect(formatDocDate(day)).toBe("1 December 2026");
    expect(formatDocDate("2026-12-01")).toBe("1 December 2026");
    expect(displayFieldValue({ type: "date" }, "2026-12-01")).toBe("1 December 2026");
    vi.unstubAllEnvs();
  });

  it("writes a stretch of days, and a single one once", () => {
    expect(formatDates("2026-12-01T00:00:00Z", "2026-12-04T00:00:00Z")).toBe("1 Dec – 4 Dec");
    expect(formatDates("2026-12-01T00:00:00Z", "2026-12-01T00:00:00Z", { day: "numeric", month: "long" })).toBe("1 December");
  });

  it("knows the part of the day by the reader's local hour", () => {
    clock = { now: Date.parse("2026-12-17T07:00:00Z"), tz: "Europe/Oslo" };
    expect(partOfDay()).toBe("morning");
    clock = { now: Date.parse("2026-12-17T07:00:00Z"), tz: "America/Los_Angeles" };
    expect(partOfDay()).toBe("evening");
  });

  it("falls back to the real time outside the app", () => {
    expect(timeAgo(new Date(Date.now() - 10 * 60_000))).toBe("10 min ago");
  });
});
