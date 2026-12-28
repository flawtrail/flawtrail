import type { Flawtrail } from "@flawtrail/plugin-kit";
import { openToWrite } from "./access.ts";
import { inParts } from "./kept.ts";
import { plain } from "./protocol.ts";

// Texts that a team sends again and again. Everybody who may reply has the same ones.

export interface Saved {
  id: string;
  name: string;
  text: string;
}
const MOST = 40;
export const savedReplies = async (f: Flawtrail): Promise<Saved[]> => (await f.storage.list<Saved>("saved:", "shared")).map((r) => r.value).toSorted((a, b) => a.name.localeCompare(b.name));

export async function saveReply(f: Flawtrail, input: Record<string, unknown>): Promise<Saved[]> {
  await openToWrite(f, String(input.box));
  const name = plain(String(input.name ?? "")).replace(/\s+/g, " ").trim().slice(0, 80);
  const text = plain(String(input.text ?? "")).trim();
  if (!name) throw new Error("Give it a name.");
  if (!text) throw new Error("Write the text first.");
  if (inParts(text).length > 1) throw new Error("This text is too long to save.");
  const all = await savedReplies(f);
  // The same name again replaces it.
  const id = all.find((s) => s.name.toLowerCase() === name.toLowerCase())?.id ?? f.uuid();
  if (all.length >= MOST && !all.some((s) => s.id === id)) throw new Error(`There can be ${MOST} saved replies. Delete one first.`);
  await f.storage.set(`saved:${id}`, { id, name, text } satisfies Saved);
  return savedReplies(f);
}
export async function dropReply(f: Flawtrail, input: Record<string, unknown>): Promise<Saved[]> {
  await openToWrite(f, String(input.box));
  if (/^[0-9a-f-]{36}$/.test(String(input.id))) await f.storage.delete(`saved:${String(input.id)}`);
  return savedReplies(f);
}
