import { describe, expect, it } from "vitest";
import { nestedLevels } from "../app/composables/useNestedHeadings";

describe("the headings of a report that is shown in a page", () => {
  it("go on from the page's own, without a gap", () => {
    expect(nestedLevels([1, 2, 3, 2, 1], 3)).toEqual([3, 4, 5, 4, 3]);
    // A cover without a title, and a theme that jumps from the second level to the fourth.
    expect(nestedLevels([2, 4, 4, 2, 3], 3)).toEqual([3, 4, 4, 3, 4]);
    expect(nestedLevels([3, 1, 2], 2)).toEqual([2, 2, 3]);
    expect(nestedLevels([], 3)).toEqual([]);
  });
  it("end at the sixth level, which is the last one there is", () => {
    expect(nestedLevels([1, 2, 3, 4, 5, 6], 3)).toEqual([3, 4, 5, 6, 6, 6]);
  });
});
