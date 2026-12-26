import { describe, expect, it } from "vitest";
import { askedPart } from "../server/utils/ranges";

describe("a part of a film", () => {
  it.each([
    // What Safari asks first, to see whether the server can do it.
    ["bytes=0-1", { from: 0, to: 1 }],
    ["bytes=0-", { from: 0, to: 999 }],
    ["bytes=400-", { from: 400, to: 999 }],
    ["bytes=400-5000", { from: 400, to: 999 }],
    ["bytes=-100", { from: 900, to: 999 }],
    ["bytes=-5000", { from: 0, to: 999 }],
  ])("%s", (header, part) => expect(askedPart(header, 1000)).toEqual(part));

  it.each(["bytes=1000-", "bytes=1000-2000", "bytes=-0"])("%s is past the end", (header) => expect(askedPart(header, 1000)).toBe("none"));

  it.each(["", "bytes=-", "bytes=5-2", "bytes=0-1,5-6", "items=0-1", "bytes=a-b"])("%s gets the whole film", (header) => expect(askedPart(header, 1000)).toBeNull());
});
