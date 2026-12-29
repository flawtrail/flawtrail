import { describe, expect, it } from "vitest";
import { emptyPicture } from "../app/composables/useNearPictures";

describe("an empty picture on the screen", () => {
  it("is as large as the real one, is another one for each, and holds nothing else", () => {
    const svg = decodeURIComponent(emptyPicture("abc", [3840, 2160]));
    expect(svg).toBe('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" id="abc" width="3840" height="2160"/>');
    expect(emptyPicture("abd", [3840, 2160])).not.toBe(emptyPicture("abc", [3840, 2160]));
    expect(decodeURIComponent(emptyPicture('"><script>', [1, 1]))).toContain('id="script"');
  });
});
