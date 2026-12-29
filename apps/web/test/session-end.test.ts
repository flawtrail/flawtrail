import { describe, expect, it } from "vitest";
import { minutesAndSeconds, sessionNotice } from "../app/utils/session-end";

const min = 60_000;

describe("saying that a session ends", () => {
  it("waits until two minutes before the idle limit", () => {
    expect(sessionNotice({ idle: 240 * min, all: 720 * min })).toEqual({ says: null, left: 240 * min, again: 238 * min });
    expect(sessionNotice({ idle: 2 * min, all: 100 * min })).toEqual({ says: "idle", left: 2 * min, again: 10_000 });
  });
  it("waits until five minutes before the longest it can last, whatever is done", () => {
    expect(sessionNotice({ idle: 240 * min, all: 30 * min })).toMatchObject({ says: null, again: 25 * min });
    expect(sessionNotice({ idle: 240 * min, all: 5 * min })).toMatchObject({ says: "end", left: 5 * min });
  });
  it("says what comes first", () => {
    expect(sessionNotice({ idle: 1 * min, all: 4 * min }).says).toBe("idle");
    expect(sessionNotice({ idle: 1.5 * min, all: 1 * min }).says).toBe("end");
  });
  it("looks again when it is over", () => {
    expect(sessionNotice({ idle: 3_000, all: 60 * min }).again).toBe(3_000);
  });
});

it("writes what is left as a clock does", () => {
  expect([120_000, 65_000, 64_001, 9_000, 0, -5].map(minutesAndSeconds)).toEqual(["2:00", "1:05", "1:05", "0:09", "0:00", "0:00"]);
});
