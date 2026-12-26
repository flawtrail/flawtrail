import type { DashboardLayout } from "@flawtrail/core";
import { describe, expect, it } from "vitest";
import { nothingIn, placeWidget, removeWidget, resizeWidget, stepWidget } from "../app/utils/dashboard";

const page: DashboardLayout = { main: [{ id: "queue" }, { id: "due", half: true }, { id: "risks", half: true }], side: [{ id: "posture" }, { id: "activity" }] };
const ids = (l: DashboardLayout) => `${l.main.map((w) => w.id + (w.half ? "/2" : "")).join(" ")} | ${l.side.map((w) => w.id).join(" ")}`;

describe("arranging the home page", () => {
  it("puts a widget where it is dropped, counted without the widget itself", () => {
    expect(ids(placeWidget(page, "queue", "main", 1))).toBe("due/2 queue risks/2 | posture activity");
    expect(ids(placeWidget(page, "risks", "main", 0))).toBe("risks/2 queue due/2 | posture activity");
    expect(ids(placeWidget(page, "queue", "main", 0))).toBe(ids(page));
  });
  it("adds a new one last, and never twice", () => {
    expect(ids(placeWidget(page, "note", "side"))).toBe("queue due/2 risks/2 | posture activity note");
    expect(ids(placeWidget(page, "queue", "side"))).toBe("due/2 risks/2 | posture activity queue");
  });
  it("forgets half a width in the narrow column", () => {
    const moved = placeWidget(page, "due", "side", 0);
    expect(ids(moved)).toBe("queue risks/2 | due posture activity");
    expect(moved.side[0]).toEqual({ id: "due" });
    expect(ids(placeWidget(moved, "due", "main", 1))).toBe("queue due risks/2 | posture activity");
  });
  it("goes step by step through both columns, and stops at the ends", () => {
    let l = page;
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) seen.push(ids((l = stepWidget(l, "queue", 1))));
    expect(seen).toEqual([
      "due/2 queue risks/2 | posture activity",
      "due/2 risks/2 queue | posture activity",
      "due/2 risks/2 | queue posture activity",
      "due/2 risks/2 | posture queue activity",
      "due/2 risks/2 | posture activity queue",
      "due/2 risks/2 | posture activity queue",
    ]);
    for (let i = 0; i < 6; i++) l = stepWidget(l, "queue", -1);
    expect(ids(l)).toBe(ids(page));
  });
  it("changes the width, takes away, and leaves the page it started from alone", () => {
    const before = structuredClone(page);
    expect(ids(resizeWidget(resizeWidget(page, "queue", true), "due", false))).toBe("queue/2 due risks/2 | posture activity");
    expect(ids(removeWidget(page, "posture"))).toBe("queue due/2 risks/2 | activity");
    expect(page).toEqual(before);
  });
  it("hides only the quiet ones when they are empty", () => {
    expect(nothingIn("released", { released: [] })).toBe(true);
    expect(nothingIn("deadlines", { deadlines: [] })).toBe(false);
    expect(nothingIn("released", {})).toBe(false);
    // What a plugin shows isn't known yet when the page is made.
    expect(nothingIn("plugin:house/news", {})).toBe(false);
  });
});
