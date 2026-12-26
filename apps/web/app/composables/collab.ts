import type { CollabProvider } from "~/live/room";

// Live editing as the pages see it. What does the work is in
// live/room.ts, which useRoom fetches after the page.

export type { CollabProvider };

/** What to tell somebody about their text. */
export interface SaveState {
  key: "saved" | "saving" | "connecting" | "reconnecting" | "offline" | "failing" | "readonly";
  icon: string;
  text: string;
  hint: string;
  /** Something is wrong with it. */
  bad?: boolean;
}

/** One answer for every page with a live text. */
export function saveState(p: CollabProvider): SaveState {
  const pending = p.pending.value;
  if (p.status.value === "offline") return { key: "offline", icon: "cloud-off", text: "Offline", hint: `${p.error.value || "Not connected."}${pending ? " Your last changes aren't saved. Copy them before you close this page." : ""}`, bad: true };
  if (!p.synced.value) return { key: "connecting", icon: "loader", text: "Connecting", hint: "Connecting to the live editing room." };
  if (p.status.value !== "connected") return { key: "reconnecting", icon: "loader", text: "Reconnecting", hint: pending ? "Your last changes are only on this page. They are sent when the connection is back, so keep it open." : "The connection is gone. It is tried again by itself.", bad: pending };
  if (!p.canEdit.value) return { key: "readonly", icon: "lock", text: "Read only", hint: pending ? "You can't change this any more, and your last changes aren't saved. Copy them before you close this page." : "You can't change this any more.", bad: pending };
  if (p.failing.value) return { key: "failing", icon: "cloud-off", text: "Not saved", hint: "The server can't save right now. It goes on trying, so keep this page open.", bad: true };
  if (pending) return { key: "saving", icon: "loader", text: "Saving", hint: "Your last changes are being saved." };
  return { key: "saved", icon: "cloud-check", text: "Saved", hint: "Everything is saved. Others see your changes as you type." };
}

export type CollabStatus = "connecting" | "connected" | "reconnecting" | "offline" | "closed";

export interface CollabUser {
  id: string;
  name: string;
  color: string;
}

// Far enough apart to tell two people from each other, with white on them and on both backgrounds.
const PALETTE = ["#1f6fd6", "#c23028", "#0b7d78", "#966300", "#8347d1", "#3f7a12", "#c92c83"];

/** A stable colour per person, so they look the same on every page. */
export function colorFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length]!;
}

/** The same, unless somebody else here has it: of two, the one whose id comes last takes one that is free. */
export function colorBeside(me: CollabUser, others: CollabUser[]): string {
  if (!others.some((o) => o.color === me.color && o.id < me.id)) return me.color;
  const taken = new Set(others.map((o) => o.color));
  return PALETTE.find((c) => !taken.has(c)) ?? me.color;
}
