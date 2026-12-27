import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref } from "vue";
import { firstChange, useUndo } from "../app/composables/useUndo";

const start = () => ({ name: "Nordic", size: 10, justify: false, palette: ["#111111", "#222222"], code: null as { styles: string } | null });

describe("undo", () => {
  const scope = effectScope();
  const draft = ref(start());
  let u: ReturnType<typeof useUndo<ReturnType<typeof start>>>;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    draft.value = start();
    u = scope.run(() => useUndo(() => draft.value, (v) => (draft.value = v)))!;
  });
  afterEach(() => vi.useRealTimers());
  /** A change, and the time until the next one. */
  const change = async (edit: (d: ReturnType<typeof start>) => void, pause = 2000) => {
    edit(draft.value);
    await nextTick();
    vi.advanceTimersByTime(pause);
  };

  it("takes back one change at a time, and brings it again", async () => {
    expect(u.canUndo.value).toBe(false);
    expect(u.undo()).toBeNull();
    await change((d) => (d.justify = true));
    await change((d) => (d.size = 12));
    expect(u.undo()).toEqual(["size"]);
    expect(draft.value).toMatchObject({ justify: true, size: 10 });
    expect(u.undo()).toEqual(["justify"]);
    expect(draft.value).toEqual(start());
    expect(u.canUndo.value).toBe(false);
    await nextTick();
    expect(u.redo()).toEqual(["justify"]);
    expect(u.redo()).toEqual(["size"]);
    expect(draft.value).toMatchObject({ justify: true, size: 12 });
    expect(u.canRedo.value).toBe(false);
  });

  it("makes typing one step until there is a pause", async () => {
    for (const name of ["A", "Ac", "Acme"]) await change((d) => (d.name = name), 100);
    await change((d) => (d.size = 11), 100);
    await change((d) => (d.size = 12), 1000);
    await change((d) => (d.size = 13));
    u.undo();
    expect(draft.value).toMatchObject({ name: "Acme", size: 12 });
    u.undo();
    expect(draft.value).toMatchObject({ name: "Acme", size: 10 });
    u.undo();
    expect(draft.value.name).toBe("Nordic");
  });

  it("makes one drag one step, however long somebody holds still in it", async () => {
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    const own = effectScope();
    const dragged = own.run(() => useUndo(() => draft.value, (v) => (draft.value = v)))!;
    const press = () => page.dispatchEvent(new Event("pointerdown"));
    const release = () => page.dispatchEvent(new Event("pointerup"));
    press();
    for (const size of [11, 12, 13]) await change((d) => (d.size = size), 3000);
    release();
    press();
    for (const size of [14, 15]) await change((d) => (d.size = size), 3000);
    release();
    await change((d) => (d.size = 16));
    dragged.undo();
    expect(draft.value.size).toBe(15);
    dragged.undo();
    expect(draft.value.size).toBe(13);
    dragged.undo();
    expect(draft.value).toEqual(start());
    own.stop();
    vi.unstubAllGlobals();
  });

  it("keeps quick clicks apart", async () => {
    await change((d) => (d.justify = true), 50);
    await change((d) => (d.justify = false), 50);
    await change((d) => d.palette.splice(0, 1), 50);
    await change((d) => d.palette.push("#333333"), 50);
    u.undo();
    expect(draft.value.palette).toEqual(["#222222"]);
    u.undo();
    expect(draft.value.palette).toEqual(start().palette);
    u.undo();
    expect(draft.value.justify).toBe(true);
  });

  it("forgets what was typed and deleted again, but not what comes after", async () => {
    await change((d) => (d.name = "Nordic!"), 100);
    await change((d) => (d.name = "Nordic"), 100);
    expect(u.canUndo.value).toBe(false);
    await change((d) => (d.name = "Nordic?"), 100);
    u.undo();
    expect(draft.value.name).toBe("Nordic");
  });

  it("drops what was undone once something else changes", async () => {
    await change((d) => (d.size = 12));
    u.undo();
    await change((d) => (d.name = "Acme"));
    expect(u.canRedo.value).toBe(false);
    u.undo();
    expect(draft.value).toEqual(start());
  });

  it("takes back a whole new draft, also one that wasn't seen yet", async () => {
    draft.value = { ...start(), name: "Restored", code: { styles: "a{}" } };
    expect(u.undo()).toEqual(["name"]);
    expect(draft.value).toEqual(start());
  });

  it("keeps the last hundred", async () => {
    for (let i = 0; i < 130; i++) await change((d) => (d.size = 100 + i));
    let n = 0;
    while (u.undo()) n++;
    expect(n).toBe(100);
    expect(draft.value.size).toBe(129);
  });
});

describe("where something changed", () => {
  it("names the first difference", () => {
    expect(firstChange({ a: 1, b: { c: "x" } }, { a: 1, b: { c: "y" } })).toEqual({ path: ["b", "c"], typed: true });
    expect(firstChange({ a: [1, 2] }, { a: [2] })).toEqual({ path: ["a"], typed: false });
    expect(firstChange({ a: null }, { a: { b: 1 } })).toEqual({ path: ["a"], typed: false });
    expect(firstChange({}, { a: "x" })).toEqual({ path: ["a"], typed: false });
    expect(firstChange({ a: [{ b: 1 }] }, { a: [{ b: 1 }] })).toBeNull();
  });
});
