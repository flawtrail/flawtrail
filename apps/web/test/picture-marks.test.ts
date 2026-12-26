import { describe, expect, it } from "vitest";
import { arrowShape, grown, handlesOf, inOrder, markAt, moved, pixelsOf, placed, resized, settled, withMark, type Mark } from "../../../packages/ui/src/picture/marks";

const picture = { width: 200, height: 100 };
const mark = (kind: Mark["kind"], x1: number, y1: number, x2: number, y2: number, id = 1): Mark => ({ id, kind, color: "#e8372c", from: { x: x1, y: y1 }, to: { x: x2, y: y2 } });

describe("the marks on a picture", () => {
  it("covers every pixel an area touches, whichever way it was drawn", () => {
    expect(pixelsOf(mark("blackout", 10.2, 5.9, 20.1, 8), picture)).toEqual({ x: 10, y: 5, width: 11, height: 3 });
    expect(pixelsOf(mark("blackout", 20.1, 8, 10.2, 5.9), picture)).toEqual({ x: 10, y: 5, width: 11, height: 3 });
  });

  it("stays on the picture and is never empty", () => {
    expect(pixelsOf(mark("blur", -5, -5, 500, 500), picture)).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    expect(pixelsOf(mark("blackout", 200, 100, 200, 100), picture)).toEqual({ x: 199, y: 99, width: 1, height: 1 });
    expect(pixelsOf(mark("blackout", 30, 30, 30, 30), picture)).toEqual({ x: 30, y: 30, width: 1, height: 1 });
  });

  it("settles on whole pixels with the top left corner first", () => {
    expect(settled(mark("box", 20.5, 30.5, 10.5, 10.5), picture)).toMatchObject({ from: { x: 10, y: 10 }, to: { x: 21, y: 31 } });
    // An arrow keeps its direction.
    expect(settled(mark("arrow", 20.4, 30.6, 10, 10), picture)).toMatchObject({ from: { x: 20, y: 31 }, to: { x: 10, y: 10 } });
  });

  it("moves without changing size, up to the edge", () => {
    expect(moved(mark("blackout", 10, 10, 30, 20), 5.4, -3, picture)).toMatchObject({ from: { x: 15, y: 7 }, to: { x: 35, y: 17 } });
    expect(moved(mark("blackout", 10, 10, 30, 20), 900, 900, picture)).toMatchObject({ from: { x: 180, y: 90 }, to: { x: 200, y: 100 } });
    expect(moved(mark("arrow", 30, 20, 10, 10), -900, 0, picture)).toMatchObject({ from: { x: 20, y: 20 }, to: { x: 0, y: 10 } });
  });

  it("resizes from any handle, and turns over past the other side", () => {
    const m = mark("blackout", 10, 10, 30, 20);
    expect(resized(m, "e", { x: 50, y: 90 }, picture)).toMatchObject({ from: { x: 10, y: 10 }, to: { x: 50, y: 20 } });
    expect(resized(m, "nw", { x: 5, y: 2 }, picture)).toMatchObject({ from: { x: 5, y: 2 }, to: { x: 30, y: 20 } });
    expect(pixelsOf(resized(m, "w", { x: 40, y: 0 }, picture), picture)).toEqual({ x: 30, y: 10, width: 10, height: 10 });
    expect(handlesOf(m)).toHaveLength(8);
    expect(handlesOf(mark("arrow", 0, 0, 9, 9)).map((h) => h.id)).toEqual(["from", "to"]);
  });

  it("is placed and resized by the keyboard", () => {
    const at = placed("blackout", { x: 100, y: 0, width: 100, height: 100 });
    expect(pixelsOf(at, picture)).toMatchObject({ x: 137, width: 26 });
    const m = mark("blackout", 10, 10, 30, 20);
    expect(grown(m, 10, -5, picture).to).toEqual({ x: 40, y: 15 });
    expect(grown(m, -90, -90, picture).to).toEqual({ x: 11, y: 11 });
    expect(grown(m, 900, 900, picture).to).toEqual({ x: 200, y: 100 });
  });

  it("finds the mark under a click", () => {
    const large = mark("blackout", 0, 0, 100, 100, 1);
    const small = mark("box", 40, 40, 60, 60, 2);
    const arrow = mark("arrow", 0, 0, 100, 100, 3);
    expect(markAt([small, large], { x: 50, y: 45 }, 1)?.id).toBe(2);
    expect(markAt([small, large], { x: 5, y: 80 }, 1)?.id).toBe(1);
    expect(markAt([arrow, small, large], { x: 50, y: 51 }, 2)?.id).toBe(3);
    expect(markAt([small, large], { x: 150, y: 50 }, 4)).toBeNull();
  });

  it("ends an arrow exactly where it points", () => {
    const shape = arrowShape(mark("arrow", 10, 50, 110, 50), 4);
    expect(shape[3]).toEqual({ x: 110, y: 50 });
    expect(Math.max(...shape.map((p) => p.x))).toBe(110);
    expect(arrowShape(mark("arrow", 5, 5, 5, 5), 4).every((p) => Number.isFinite(p.x + p.y))).toBe(true);
  });

  it("paints black over a blur, whichever came first", () => {
    expect(inOrder([mark("arrow", 0, 0, 1, 1, 1), mark("blackout", 0, 0, 1, 1, 2), mark("blur", 0, 0, 1, 1, 3)]).map((m) => m.id)).toEqual([3, 2, 1]);
  });

  it("crops last, so that every other mark is in what is kept", () => {
    expect(inOrder([mark("crop", 0, 0, 9, 9, 1), mark("arrow", 0, 0, 1, 1, 2), mark("blur", 0, 0, 1, 1, 3)]).map((m) => m.kind)).toEqual(["blur", "arrow", "crop"]);
  });

  it("has one crop at most, and leaves the other marks alone", () => {
    const marks = [mark("box", 0, 0, 9, 9, 1), mark("crop", 0, 0, 50, 50, 2)];
    expect(withMark(marks, mark("crop", 10, 10, 90, 90, 3)).map((m) => m.id)).toEqual([1, 3]);
    expect(withMark(marks, mark("crop", 5, 5, 60, 60, 2))).toEqual([marks[0], mark("crop", 5, 5, 60, 60, 2)]);
    expect(withMark(marks, mark("box", 20, 20, 30, 30, 4)).map((m) => m.id)).toEqual([1, 2, 4]);
  });

  it("takes hold of a crop by its edge, so that marks inside it can be reached", () => {
    const crop = mark("crop", 10, 10, 190, 90, 1);
    expect(markAt([crop], { x: 100, y: 50 }, 4)).toBeNull();
    expect(markAt([crop], { x: 12, y: 50 }, 4)?.id).toBe(1);
    expect(markAt([crop, mark("box", 90, 40, 110, 60, 2)], { x: 100, y: 50 }, 4)?.id).toBe(2);
    expect(pixelsOf(placed("crop", { x: 0, y: 0, width: 200, height: 100 }), picture)).toEqual({ x: 20, y: 10, width: 160, height: 80 });
  });
});
