import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { session } from "../app/session.ts";
import type { Board, Engine } from "../app/drawing.ts";

const records = vi.hoisted(() => vi.fn());
vi.mock("@flawtrail/plugin-kit/view", () => ({ flawtrail: { unsaved: vi.fn() } }));
vi.mock("../app/adapter", () => ({ records, t: (s: string) => s, errorMessage: (e: Error) => e.message }));
vi.mock("../app/drawing", () => ({
  thumbnail: async () => "", validate: (scene: unknown) => scene,
  drawing: () => ({ background: "#ffffff", files: {}, elements: [] }),
}));

function start() {
  const board: Board = { id: "one", unchanged: false, title: "Initial", author: "Team", label: "Scope",
    engagementId: "e1", writable: true, revision: 1, content: { elements: [], background: "#ffffff", files: {} } };
  const live = session(board.id, board, vi.fn());
  const editor = { getSceneElementsIncludingDeleted: () => [], getAppState: () => ({ viewBackgroundColor: "#ffffff" }),
    addFiles: vi.fn(), updateScene: vi.fn(), scrollToContent: vi.fn() };
  live.start(editor as unknown as Parameters<typeof live.start>[0],
    { hashElementsVersion: () => 1, CaptureUpdateAction: { NEVER: "NEVER" } } as unknown as Engine);
  return { live, board, editor };
}

beforeEach(() => {
  records.mockReset();
  vi.useFakeTimers();
  vi.stubGlobal("document", { hidden: false });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("reflects read-only changes immediately and keeps checking for restored access", async () => {
  const { live } = start();
  records.mockResolvedValueOnce({ unchanged: true, writable: false }).mockResolvedValueOnce({ unchanged: true, writable: true });
  await vi.advanceTimersByTimeAsync(2200);
  expect(live.state.board.writable).toBe(false);
  live.change(true);
  expect(live.state.dirty).toBe(false);
  await vi.advanceTimersByTimeAsync(2200);
  expect(live.state.board.writable).toBe(true);
  expect(records).toHaveBeenCalledTimes(2);
  live.stop();
});

it("preserves a denied draft, refuses to discard it and retries only when writable", async () => {
  const { live, board, editor } = start();
  records.mockRejectedValueOnce(Object.assign(new Error("Read only"), { status: 403 }))
    .mockResolvedValueOnce({ ...board, title: "Remote", writable: false, revision: 2 })
    .mockResolvedValueOnce({ unchanged: true, writable: true })
    .mockResolvedValueOnce({ revision: 2, author: "Team" });
  live.state.title = "Local";
  live.change(true);
  expect(await live.save()).toBe(false);
  await vi.advanceTimersByTimeAsync(2200);
  expect(live.state).toMatchObject({ title: "Local", dirty: true, board: { writable: false } });
  expect(editor.updateScene).not.toHaveBeenCalled();
  expect(await live.save()).toBe(false);
  expect(records).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2900);
  expect(live.state.dirty).toBe(false);
  expect(records).toHaveBeenLastCalledWith("update", expect.objectContaining({ body: expect.objectContaining({ title: "Local", revision: 1 }) }));
  live.stop();
});

it("only confirms a restore after the draft and restored revision have been saved", async () => {
  const { live, board } = start();
  live.change(true);
  records.mockRejectedValueOnce(new Error("offline"));
  expect(await live.restore("v1")).toBe(false);
  expect(records).toHaveBeenCalledTimes(1);
  records.mockResolvedValueOnce({ revision: 2 }).mockResolvedValueOnce({ ...board, title: "Prior" }).mockResolvedValueOnce({ revision: 3 });
  expect(await live.restore("v1")).toBe(true);
  expect(live.state.board).toMatchObject({ title: "Prior", revision: 3 });
  live.stop();
});
