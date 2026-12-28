import { randomBytes } from "node:crypto";
import * as Y from "yjs";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import type { Peer } from "crossws";
import { documentHash, normalizeDocument, writeJsonToFragment } from "@flawtrail/editor/collab";
import { isAway, type DocNode } from "@flawtrail/core";
import { demoOn, openChannel, type Channel, type ChannelListener } from "@flawtrail/db";
import type { SessionUser } from "./auth";
import { Servers, type ServerPart } from "./collab-servers";
import { digestOf, parseRoom, storeOf, textIn, together, type Edit, type Fragments, type Store } from "./collab-store";

// Live collaboration over the websocket at /collab (server/routes/collab.ts),
// with the y-websocket framing (0 sync, 1 awareness, 3 query awareness, and 4 and 5 of our own).
//
// A room is one Y.Doc holding several XmlFragments:
//   finding:<id>  one fragment per narrative field (description, impact, …)
//   report:<id>   one fragment per report section (keyed by section id)
// so everyone working on a finding or a report shares one connection, and
// several editors on one page stay in step.
//
// Persistence: a moment after the last edit the room writes each changed
// fragment's ProseMirror JSON to its column (the JSON is what everything else
// reads: preview, PDF, versions, search) and the encoded Yjs state, so a
// reopened room keeps its history and merges offline edits.
//
// With several web servers each has a room of its own for a text that is open there.
// They send each other every edit (utils/collab-servers.ts), and put together what they
// have whenever they save (utils/collab-store.ts). So none of them is in charge, and
// when one is gone the others have what it told them, and save that.

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;
const MSG_QUERY_AWARENESS = 3;
/** Ours: something outside the document changed (facts, evidence, comments); fetch it again. */
const MSG_CHANGED = 4;
/** Ours, to one person: 1 or 0, whether the database has it, and how many of their edits that is about. */
const MSG_SAVED = 5;
const PERSIST_DEBOUNCE_MS = 1200;
const PERSIST_MAX_WAIT_MS = 6000;
/** After the database refused. */
const PERSIST_RETRY_MS = 5000;
/** Edits made at another server are saved there. This one makes sure of it. */
const PERSIST_FOR_OTHERS_MS = 10_000;
const EVICT_IDLE_MS = 60_000;
/** Messages kept for somebody whose room is still loading. */
const EARLY_MESSAGES = 1000;
/**
 * What one text may grow to, and all that are open here together, in bytes as Yjs writes them down.
 * In memory it can be thirty times that. A long report is some hundred kilobytes, with everything
 * that was ever taken out of it.
 */
export const mayGrowTo = () => (demoOn() ? { text: 512 * 1024, all: 4 * 1024 * 1024 } : { text: 8 * 1024 * 1024, all: 64 * 1024 * 1024 });
/** A name, a colour and where the caret is. */
const CURSOR_BYTES = 8 * 1024;
/** A tab has one cursor. */
const CURSORS = 5;
/** How often one connection may ask for the whole text or for everybody's cursor. A browser asks once. */
const QUESTIONS = 20;
/** People in all texts of a demo together. */
const DEMO_PEOPLE = 500;
export const TOO_MUCH = 4413;
const PEER_SILENCE_MS = 90_000;
/** How long another server gets to save before somebody here reads the text. */
const SAVE_ELSEWHERE_MS = 3000;
/** How often to look in the database for what other servers wrote, when they can't be heard. */
const LOOK_MS = 3000;

/** Where an edit came from, when it isn't a person here: the database, or another server. */
const STORED = Symbol("stored");
class Elsewhere {
  constructor(readonly server: string) {}
}

export interface CollabTicket {
  room: string;
  sessionId: string;
}

/** Before a websocket opens, at any address: there is one. Thrown, so that nothing else looks at the request. */
export function onlyCollab({ url }: { url: string }) {
  const path = URL.parse(url)?.pathname;
  if (path !== "/collab") throw new Response(null, { status: path ? 404 : 400 });
}

/** Lets a browser into a room: once, and within a minute. */
export async function mintCollabTicket({ room, sessionId }: CollabTicket): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  await prisma.$executeRaw`
    WITH old AS (DELETE FROM "LiveTicket" WHERE "expiresAt" < now() AT TIME ZONE 'utc')
    INSERT INTO "LiveTicket" ("tokenHash", "room", "sessionId", "expiresAt")
    VALUES (${hashSecret(token)}, ${room}, ${sessionId}, now() AT TIME ZONE 'utc' + interval '1 minute')`;
  return token;
}

/** Whoever deletes it has it, so it works once, whichever servers are asked at the same moment. */
export async function consumeCollabTicket(token: string | null | undefined): Promise<CollabTicket | null> {
  if (!token) return null;
  const [t] = await prisma.$queryRaw<(CollabTicket & { valid: boolean })[]>`
    DELETE FROM "LiveTicket" WHERE "tokenHash" = ${hashSecret(token)}
    RETURNING "room", "sessionId", "expiresAt" > now() AT TIME ZONE 'utc' AS "valid"`;
  return t?.valid ? { room: t.room, sessionId: t.sessionId } : null;
}

/** What somebody may do in a room now, or null. A connection lives longer than what allowed it, so this is asked again while it is open. */
async function roomAccess(sessionId: string, room: string, active = false): Promise<{ user: SessionUser; canEdit: boolean } | null> {
  const user = await userOfSession(sessionId, active);
  const p = parseRoom(room);
  if (!user || !p) return null;
  if (p.kind === "finding") {
    const f = await prisma.finding.findUnique({ where: { id: p.id } });
    const a = f && (await findingAccessFor(user, f));
    return a?.view === "full" ? { user, canEdit: a.canEdit } : null;
  }
  const e = await prisma.engagement.findUnique({ where: { id: p.id } });
  const a = e && !isAway(e.lock) && (await engagementAccessFor(user, e));
  return a && a.view === "full" ? { user, canEdit: a.canWrite } : null;
}

// ---------------------------------------------------------------------------

interface PeerState {
  user: SessionUser;
  sessionId: string;
  canEdit: boolean;
  clientIds: Set<number>;
  lastSeenAt: number;
  /** Edits that arrived over this connection. */
  received: number;
  questions: number;
  /** Wrote something since their rights were last looked at. */
  active: boolean;
}

type Person = { id: string; name: string };

/** The fragments that a transaction changed something in. */
function fragmentsIn(tr: Y.Transaction): string[] {
  const names = new Set<string>();
  for (let type of tr.changed.keys()) {
    while (type._item) type = type._item.parent as typeof type;
    names.add(Y.findRootTypeKey(type));
  }
  return [...names];
}

/** What the database had when this server last looked: the print of the row, and a hash per fragment. */
interface Known {
  print: string;
  hashes: Map<string, string>;
}
/** Who edited which fragments, and whether it was here. The last one is last. */
type Editors = Map<string, { names: Set<string>; here: boolean }>;
const hashesOf = (all: Fragments) => new Map(Object.entries(all).map(([name, json]) => [name, documentHash(json)]));

/** What a room needs from the servers around it. */
interface Around {
  /** Whether it is open on another server too. */
  shared(room: string): boolean;
  post(key: string, make: () => ServerPart | null, now?: boolean): void;
  gone(r: Room): void;
  /** Bytes of every text that is open here. */
  size(): number;
}

class Room {
  readonly doc = new Y.Doc({ gc: true });
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  readonly peers = new Map<Peer, PeerState>();
  /** Nobody is let in before this: an empty document would be taken for the text, and saved over it. */
  readonly loaded: Promise<unknown>;
  /** People who are on their way in, and others who need the room for a moment. */
  joining = 0;
  private readonly store: Store;
  private known: Known | null = null;
  /** Bytes, counted when it was last saved, and everything that came in since. */
  size = 0;

  // Since the last save.
  /** There are edits that may not be in the database. */
  private dirty = false;
  private firstEditAt = 0;
  private touched = new Set<string>();
  private editors: Editors = new Map();

  // For the other servers.
  private unsent: Uint8Array[] = [];
  private unsentBy = new Map<string, Set<string>>();
  private movedCursors = new Set<number>();
  /** Cursors of people who are connected to another server. */
  private cursorsElsewhere = new Map<number, string>();

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private persisting: Promise<void> | null = null;
  private evictTimer: ReturnType<typeof setTimeout> | null = null;
  private sweepTimer: ReturnType<typeof setInterval>;
  private gone = false;

  constructor(
    readonly id: string,
    private readonly around: Around,
  ) {
    this.store = storeOf(id);
    this.awareness.setLocalState(null);
    this.doc.on("afterTransaction", (tr: Y.Transaction) => this.edited(tr));
    this.doc.on("update", (u: Uint8Array, origin: unknown) => {
      this.size += u.length;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeUpdate(enc, u);
      this.sendAll(encoding.toUint8Array(enc), origin);
      if (origin !== STORED && !(origin instanceof Elsewhere) && this.around.shared(this.id)) this.sendElsewhere(u);
    });
    this.awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => this.moved([...added, ...updated], removed, origin));
    this.loaded = this.save();
    // The next one who comes gets a new room, and a new try.
    this.loaded.catch(() => this.destroy());
    this.sweepTimer = setInterval(() => void this.sweep(), 30_000);
    this.sweepTimer.unref?.();
  }

  // ── Edits ──

  private edited(tr: Y.Transaction) {
    if (tr.origin === STORED || !tr.changed.size) return;
    const names = fragmentsIn(tr);
    for (const name of names) this.touched.add(name);
    this.dirty = true;
    if (tr.origin instanceof Elsewhere) {
      if (!this.saveTimer) this.schedule(PERSIST_FOR_OTHERS_MS);
      return;
    }
    const peer = this.peers.get(tr.origin as Peer);
    if (peer) peer.active = true;
    const user = peer?.user.id ?? (tr.origin as { userId?: string | null } | null)?.userId;
    if (user) {
      this.credit(user, names, true);
      if (this.around.shared(this.id)) this.unsentBy.set(user, new Set([...(this.unsentBy.get(user) ?? []), ...names]));
    }
    this.saveSoon();
  }

  private credit(user: string, names: Iterable<string>, here: boolean) {
    const e = this.editors.get(user) ?? { names: new Set(), here: false };
    for (const name of names) e.names.add(name);
    e.here ||= here;
    // The last one who edited is the last one in it.
    this.editors.delete(user);
    this.editors.set(user, e);
  }

  /** Replace one fragment from outside the editors (restore, template, AI apply via API). */
  replace(name: string, json: DocNode, userId: string | null) {
    writeJsonToFragment(this.doc.getXmlFragment(name), json, { userId });
  }

  // ── Other servers ──

  private sendElsewhere(update: Uint8Array) {
    this.unsent.push(update);
    this.around.post(`update:${this.id}`, () => {
      const data = Y.mergeUpdates(this.unsent);
      const by = [...this.unsentBy].map(([user, names]): [string, string[]] => [user, [...names]]);
      this.unsent = [];
      this.unsentBy.clear();
      return { t: "update", room: this.id, data, by };
    });
  }

  hear(from: string, p: Extract<ServerPart, { t: "update" | "awareness" }>) {
    if (p.t === "awareness") return awarenessProtocol.applyAwarenessUpdate(this.awareness, p.data, new Elsewhere(from));
    for (const [user, names] of p.by) this.credit(user, names, false);
    Y.applyUpdate(this.doc, p.data, new Elsewhere(from));
  }

  /** Find out whether another server has something this one doesn't. */
  compare(back = false) {
    if (!this.known) return;
    this.around.post(`ask:${this.id}`, () => (this.gone ? null : { t: "ask", room: this.id, vector: Y.encodeStateVector(this.doc), digest: digestOf(this.doc), back }), true);
  }

  /** Whoever asks has it open, also when that wasn't heard. */
  async answer({ vector, digest, back }: Extract<ServerPart, { t: "ask" }>) {
    await this.loaded;
    if (this.gone) return;
    if (!back) this.showCursors([...this.peers.values()].flatMap((st) => [...st.clientIds]));
    if (digest === digestOf(this.doc)) return;
    this.sendElsewhere(Y.encodeStateAsUpdate(this.doc, vector));
    if (!back) this.compare(true);
  }

  serverGone(server: string) {
    const theirs = [...this.cursorsElsewhere].filter(([, s]) => s === server).map(([id]) => id);
    awarenessProtocol.removeAwarenessStates(this.awareness, theirs, new Elsewhere(server));
  }

  // ── People ──

  enter(peer: Peer, who: Pick<PeerState, "user" | "sessionId" | "canEdit">) {
    if (this.evictTimer) clearTimeout(this.evictTimer);
    this.evictTimer = null;
    this.peers.set(peer, { ...who, clientIds: new Set(), lastSeenAt: Date.now(), received: 0, questions: 0, active: false });
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    syncProtocol.writeSyncStep1(enc, this.doc);
    peer.send(encoding.toUint8Array(enc));
    if (this.awareness.getStates().size) peer.send(this.cursors([...this.awareness.getStates().keys()]));
  }

  leave(peer: Peer) {
    const st = this.peers.get(peer);
    if (!st) return;
    this.peers.delete(peer);
    if (st.clientIds.size) awarenessProtocol.removeAwarenessStates(this.awareness, [...st.clientIds], null);
    if (this.peers.size === 0) void this.flush();
    this.rest();
  }

  /** When nobody is here any more, the room goes too, but not with text that isn't saved. */
  rest() {
    if (this.peers.size || this.joining || this.gone) return;
    if (this.evictTimer) clearTimeout(this.evictTimer);
    this.evictTimer = setTimeout(async () => {
      await this.flush();
      if (this.peers.size || this.joining) return;
      if (this.dirty) this.rest();
      else this.destroy();
    }, EVICT_IDLE_MS);
    this.evictTimer.unref?.();
  }

  private drop(peer: Peer, code = 4403, why = "Access changed") {
    try {
      peer.close(code, why);
    } catch {
      /* gone */
    }
    this.leave(peer);
  }

  revoke(userId: string) {
    for (const [peer, st] of this.peers) if (st.user.id === userId) this.drop(peer);
  }

  /** Whoever may do something else than when they came has to come in again: signed out, off the team, another role, or the engagement was closed. */
  async recheck(userId?: string | null) {
    await Promise.all(
      [...this.peers].map(async ([peer, st]) => {
        if (userId && st.user.id !== userId) return;
        const active = st.active;
        st.active = false;
        try {
          const now = await roomAccess(st.sessionId, this.id, active);
          if (now?.canEdit !== st.canEdit && this.peers.has(peer)) this.drop(peer);
        } catch (e) {
          // Nobody is thrown out because the database is away for a moment.
          st.active ||= active;
          console.error(`[collab] could not check who is in ${this.id}`, e);
        }
      }),
    );
  }

  private async sweep() {
    const cutoff = Date.now() - PEER_SILENCE_MS;
    for (const [peer, st] of this.peers) {
      if (st.lastSeenAt > cutoff) continue;
      try {
        peer.terminate();
      } catch {
        /* gone */
      }
      this.leave(peer);
    }
    await this.recheck();
  }

  private destroy() {
    if (this.gone) return;
    this.gone = true;
    if (this.evictTimer) clearTimeout(this.evictTimer);
    if (this.saveTimer) clearTimeout(this.saveTimer);
    clearInterval(this.sweepTimer);
    this.awareness.destroy();
    this.doc.destroy();
    this.around.gone(this);
  }

  // ── Messages ──

  /** Whether there is room for that much more. What was written and taken out again doesn't count, so it is counted again first. */
  private fits(more: number): boolean {
    const { text, all } = mayGrowTo();
    const fits = () => this.size + more <= text && this.around.size() + more <= all;
    if (fits()) return true;
    this.size = Y.encodeStateAsUpdate(this.doc).length;
    return fits();
  }

  handle(peer: Peer, data: Uint8Array) {
    const st = this.peers.get(peer);
    if (!st) return;
    st.lastSeenAt = Date.now();
    const tooMuch = () => this.drop(peer, TOO_MUCH, "Too much");
    const dec = decoding.createDecoder(data);
    const type = decoding.readVarUint(dec);
    if (type === MSG_SYNC) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      const sub = decoding.readVarUint(dec);
      if (sub === syncProtocol.messageYjsSyncStep1) {
        if (++st.questions > QUESTIONS) return tooMuch();
        syncProtocol.readSyncStep1(dec, enc, this.doc);
      } else if (st.canEdit && (sub === syncProtocol.messageYjsSyncStep2 || sub === syncProtocol.messageYjsUpdate)) {
        if (!this.fits(data.length)) return tooMuch();
        // An update either way.
        syncProtocol.readUpdate(dec, this.doc, peer);
        st.received++;
        // It held nothing new: it is in the database, or somebody waits to hear that it is.
        if (this.dirty) this.saveSoon();
        else if (!this.persisting) this.tellSaved(true, peer);
      }
      if (encoding.length(enc) > 1) peer.send(encoding.toUint8Array(enc));
    } else if (type === MSG_AWARENESS) {
      if (data.length > CURSOR_BYTES) return tooMuch();
      awarenessProtocol.applyAwarenessUpdate(this.awareness, this.signed(decoding.readVarUint8Array(dec), st.user), peer);
      if (st.clientIds.size > CURSORS) return tooMuch();
    } else if (type === MSG_QUERY_AWARENESS) {
      if (++st.questions > QUESTIONS) return tooMuch();
      peer.send(this.cursors([...this.awareness.getStates().keys()]));
    }
  }

  /** Their cursor under their own name, whatever they call themselves, and not one of somebody else. */
  private signed(update: Uint8Array, { id, name }: Person): Uint8Array {
    const dec = decoding.createDecoder(update);
    const theirs: [cursor: number, clock: number, state: string][] = [];
    for (let left = decoding.readVarUint(dec); left > 0; left--) {
      const [cursor, clock, said] = [decoding.readVarUint(dec), decoding.readVarUint(dec), JSON.parse(decoding.readVarString(dec)) as { user?: { color?: unknown } } | null];
      const who = this.awareness.getStates().get(cursor)?.user as Person | undefined;
      if (who && who.id !== id) continue;
      const color = /^#[0-9a-f]{6}$/i.exec(String(said?.user?.color))?.[0];
      theirs.push([cursor, clock, JSON.stringify(said && { ...said, user: { id, name, color } })]);
    }
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, theirs.length);
    for (const [cursor, clock, state] of theirs) {
      encoding.writeVarUint(enc, cursor);
      encoding.writeVarUint(enc, clock);
      encoding.writeVarString(enc, state);
    }
    return encoding.toUint8Array(enc);
  }

  private cursors(ids: number[]): Uint8Array {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_AWARENESS);
    encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, ids));
    return encoding.toUint8Array(enc);
  }

  private moved(there: number[], removed: number[], origin: unknown) {
    const peer = this.peers.get(origin as Peer);
    if (peer) {
      for (const id of there) peer.clientIds.add(id);
      for (const id of removed) peer.clientIds.delete(id);
    }
    this.sendAll(this.cursors([...there, ...removed]), null);
    if (origin instanceof Elsewhere) for (const id of there) this.cursorsElsewhere.set(id, origin.server);
    // Somebody who was connected to another server is here now.
    else if (peer) for (const id of there) this.cursorsElsewhere.delete(id);
    if (this.around.shared(this.id)) this.showCursors([...there, ...removed].filter((id) => !this.cursorsElsewhere.has(id)));
    for (const id of removed) this.cursorsElsewhere.delete(id);
  }

  /** To the other servers. Each only speaks for the people who are connected to it. */
  private showCursors(ids: number[]) {
    if (!ids.length) return;
    for (const id of ids) this.movedCursors.add(id);
    this.around.post(`awareness:${this.id}`, () => {
      const data = awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...this.movedCursors]);
      this.movedCursors.clear();
      return { t: "awareness", room: this.id, data };
    });
  }

  private sendAll(msg: Uint8Array, except: unknown) {
    for (const peer of this.peers.keys()) {
      if (peer === except) continue;
      try {
        peer.send(msg);
      } catch (e) {
        console.error("[collab] send failed", e);
      }
    }
  }

  /** Whether what they wrote is in the database: everybody's, or one person's. */
  private tellSaved(ok: boolean, only?: Peer) {
    for (const [peer, st] of this.peers) {
      if (!st.canEdit || (only && peer !== only)) continue;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SAVED);
      encoding.writeVarUint(enc, ok ? 1 : 0);
      encoding.writeVarUint(enc, st.received);
      try {
        peer.send(encoding.toUint8Array(enc));
      } catch {
        /* gone */
      }
    }
  }

  /** Tell everyone here to fetch what isn't part of the document again. */
  changed() {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_CHANGED);
    this.sendAll(encoding.toUint8Array(enc), null);
  }

  // ── Saving ──

  private schedule(wait: number) {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), wait);
  }

  private saveSoon() {
    const now = Date.now();
    this.firstEditAt ||= now;
    this.schedule(now - this.firstEditAt >= PERSIST_MAX_WAIT_MS ? 0 : PERSIST_DEBOUNCE_MS);
  }

  /** Write what isn't in the database yet. With `look`, also fetch what others wrote there. */
  async flush(look = false): Promise<void> {
    // When it can't be loaded, whoever wanted to get in was told, and there is nothing to write.
    await this.loaded.catch(() => undefined);
    while (this.persisting) await this.persisting;
    if (this.gone || (!this.dirty && !look)) return;
    this.persisting = this.persist().finally(() => (this.persisting = null));
    await this.persisting;
  }

  /** Change it from outside the editors, with everything here saved first. Null: it was deleted, or locked away. */
  async change<T>(edit: Edit<T>): Promise<{ result: T } | null> {
    await this.loaded;
    while (this.persisting) await this.persisting;
    let result: { result: T } | null = null;
    const work = this.save({ change: edit.change, done: async (tx) => void (result = { result: await edit.done(tx) }) });
    // Whoever else wants to save waits, and hears nothing of what went wrong here.
    this.persisting = work.then(
      () => undefined,
      () => undefined,
    ).finally(() => (this.persisting = null));
    try {
      if (!(await work)) return null;
    } catch (e) {
      // What people wrote is still to be saved, whatever came of this.
      if (this.dirty) this.saveSoon();
      throw e;
    }
    if (!this.dirty) this.tellSaved(true);
    return result;
  }

  private async persist() {
    try {
      const there = await this.save();
      // What came in meanwhile is saved, and told, the next time.
      if (there && !this.dirty) this.tellSaved(true);
    } catch (e) {
      console.error(`[collab] could not persist ${this.id}`, e);
      if (!this.dirty) return;
      this.schedule(PERSIST_RETRY_MS);
      this.tellSaved(false);
    }
  }

  /**
   * Put what is here and what is in the database together, in both places. This is also how
   * a room is loaded: it is empty then. False when the text was deleted.
   *
   * What only the database could say changes the document here after it is written, never
   * before. If the JSON were written into a document twice, by two servers or by one that
   * tried again, a tab that stayed open would have every paragraph twice.
   *
   * An `edit` goes the same way: into the database first, and to the people here and at
   * other servers when it is there.
   */
  private async save(edit?: Edit<void>): Promise<boolean> {
    const { known, dirty, touched, editors } = this;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.dirty = false;
    this.firstEditAt = 0;
    this.touched = new Set();
    this.editors = new Map();
    const mine = new Uint8Array(Y.encodeStateAsUpdate(this.doc));
    this.size = mine.length;
    const all = known && dirty ? textIn(this.doc, known.hashes.keys()) : {};
    try {
      const found = await this.store.locked(async (row) => {
        if (!row) return null;
        if (!edit && row.print === known?.print) {
          if (!dirty) return { known, theirs: null };
          const changed = Object.fromEntries(Object.entries(all).filter(([name, json]) => documentHash(json) !== known.hashes.get(name)));
          const print = await row.write({ state: mine, changed, all, editors: whoChanged(editors, known, all) });
          return { known: { print, hashes: hashesOf(all) }, theirs: null };
        }
        const t = together(await row.read(), mine, touched);
        // Another server may have saved the text already. Who wrote it here still has to be known.
        const by = whoChanged(t.grew ? editors : new Map([...editors].filter(([, e]) => e.here)), known, t.all);
        let print = t.grew || by.length ? await row.write({ state: new Uint8Array(Y.encodeStateAsUpdate(t.doc)), changed: t.changed, all: t.all, editors: by }) : row.print;
        if (!edit) return { known: { print, hashes: hashesOf(t.all) }, theirs: t };
        const wanted = await edit.change(row.tx, t.all);
        for (const [name, json] of Object.entries(wanted)) writeJsonToFragment(t.doc.getXmlFragment(name), json, "edit");
        const state = new Uint8Array(Y.encodeStateAsUpdate(t.doc));
        if (state.length > mayGrowTo().text) throw sayError(413, "changed.tooLong");
        const text = { ...t.all, ...textIn(t.doc, Object.keys(wanted)) };
        const changed = Object.fromEntries(Object.entries(text).filter(([name, json]) => !t.all[name] || documentHash(json) !== documentHash(t.all[name])));
        if (Object.keys(changed).length) print = await row.write({ state, changed, all: text, editors: [], byEdit: true });
        await edit.done(row.tx);
        return { known: { print, hashes: hashesOf(text) }, theirs: { ...t, seeded: t.seeded || Object.keys(changed).length > 0 } };
      });
      if (!found && !known) throw new Error(`${this.id} doesn't exist`);
      if (!found) return false;
      this.known = found.known;
      if (found.theirs) {
        const news = Y.encodeStateAsUpdate(found.theirs.doc, Y.encodeStateVector(this.doc));
        Y.applyUpdate(this.doc, news, STORED);
        if (found.theirs.seeded && this.around.shared(this.id)) this.sendElsewhere(news);
      }
      return true;
    } catch (e) {
      // It is all still to be done, with what came in meanwhile.
      this.dirty ||= dirty;
      for (const name of touched) this.touched.add(name);
      const later = this.editors;
      this.editors = editors;
      for (const [user, { names, here }] of later) this.credit(user, names, here);
      throw e;
    }
  }
}

/** Of what people wrote in, the fragments that read differently now. */
function whoChanged(editors: Editors, known: Known | null, all: Fragments): [string, string[]][] {
  return [...editors].flatMap(([user, e]): [string, string[]][] => {
    const names = [...e.names].filter((n) => known && all[n] && documentHash(all[n]) !== known.hashes.get(n));
    return names.length ? [[user, names]] : [];
  });
}

export class Rooms implements Around {
  private rooms = new Map<string, Room>();
  private byPeer = new Map<Peer, Room>();
  /** Who is on their way in, and what they sent already. */
  private early = new Map<Peer, { messages: Uint8Array[]; bytes: number }>();
  readonly servers: Servers;
  /** Per server the texts that are open there, and who is in them. */
  private elsewhere = new Map<string, Map<string, Person[]>>();
  /** What to do when a server saved something it was asked for. */
  private asked = new Map<string, (server: string) => void>();
  private lastAsked = 0;
  private looking: ReturnType<typeof setInterval> | undefined;

  constructor(open: (on: ChannelListener) => Channel) {
    this.servers = new Servers(open, {
      introduce: () => this.introduce(),
      part: (from, p) => this.hear(from, p),
      missed: (server) => void this.elsewhere.delete(server),
      gone: (server) => {
        this.elsewhere.delete(server);
        for (const r of this.rooms.values()) r.serverGone(server);
        for (const saved of [...this.asked.values()]) saved(server);
      },
    });
  }

  /** Listen to the other servers from now on. */
  start() {
    this.servers.start();
    this.looking = setInterval(() => {
      if (this.servers.blind) for (const r of this.rooms.values()) void r.flush(true);
    }, LOOK_MS);
    this.looking.unref?.();
  }

  /** Save everything, before the server stops. */
  async stop() {
    clearInterval(this.looking);
    await Promise.all([...this.rooms.values()].map((r) => r.flush()));
    await this.servers.stop();
  }

  get(id: string) {
    return this.rooms.get(id);
  }

  /** How many texts are open, and how many are writing in them. */
  get open() {
    return { texts: this.rooms.size, people: this.byPeer.size };
  }

  /** The room, for as long as `work` takes at least. */
  private async inside<T>(id: string, work: (r: Room) => Promise<T>): Promise<T> {
    let room = this.rooms.get(id);
    if (!room) {
      room = new Room(id, this);
      this.rooms.set(id, room);
      this.sayWho(id);
    }
    room.joining++;
    try {
      return await work(room);
    } finally {
      room.joining--;
      room.rest();
    }
  }

  size() {
    let all = 0;
    for (const r of this.rooms.values()) all += r.size;
    return all;
  }

  async join(t: CollabTicket, peer: Peer) {
    if (demoOn() && this.byPeer.size + this.early.size >= DEMO_PEOPLE) return void peer.close(4500, "Unavailable");
    this.early.set(peer, { messages: [], bytes: 0 });
    try {
      await this.inside(t.room, async (room) => {
        // A ticket is a minute old at most, and a lot can change in a minute.
        const [now] = await Promise.all([roomAccess(t.sessionId, t.room), room.loaded]);
        const sent = this.early.get(peer);
        if (!sent) return;
        if (!now) return void peer.close(4403, "Access changed");
        this.byPeer.set(peer, room);
        room.enter(peer, { user: now.user, sessionId: t.sessionId, canEdit: now.canEdit });
        this.sayWho(room.id);
        this.early.delete(peer);
        for (const data of sent.messages) room.handle(peer, data);
      });
    } finally {
      this.early.delete(peer);
    }
  }

  leave(peer: Peer) {
    this.early.delete(peer);
    const r = this.byPeer.get(peer);
    this.byPeer.delete(peer);
    if (!r) return;
    r.leave(peer);
    this.sayWho(r.id);
  }

  handle(peer: Peer, data: Uint8Array) {
    const early = this.early.get(peer);
    if (!early) return this.byPeer.get(peer)?.handle(peer, data);
    early.bytes += data.length;
    if (early.messages.length < EARLY_MESSAGES && early.bytes <= mayGrowTo().text) return void early.messages.push(data.slice());
    // Not dropped in silence: the browser comes back and sends what is missing.
    this.early.delete(peer);
    peer.close(4500, "Unavailable");
  }

  // ── The servers around it ──

  shared(room: string) {
    for (const rooms of this.elsewhere.values()) if (rooms.has(room)) return true;
    return false;
  }

  post(key: string, make: () => ServerPart | null, now?: boolean) {
    this.servers.post(key, make, now);
  }

  gone(r: Room) {
    if (this.rooms.get(r.id) !== r) return;
    this.rooms.delete(r.id);
    this.sayWho(r.id);
  }

  private introduce() {
    for (const id of this.rooms.keys()) this.sayWho(id);
  }

  private sayWho(id: string) {
    this.post(`here:${id}`, () => ({ t: "here", room: id, people: this.rooms.has(id) ? this.people(id) : null }));
  }

  private hear(from: string, p: ServerPart) {
    const room = "room" in p ? this.rooms.get(p.room) : undefined;
    switch (p.t) {
      case "hi":
        this.introduce();
        break;
      case "here": {
        const there = this.elsewhere.get(from) ?? new Map<string, Person[]>();
        const fresh = p.people && !there.has(p.room);
        if (p.people) there.set(p.room, p.people);
        else there.delete(p.room);
        this.elsewhere.set(from, there);
        if (fresh) room?.compare();
        break;
      }
      case "ask":
        room?.answer(p).catch(() => undefined);
        break;
      case "update":
      case "awareness":
        room?.hear(from, p);
        break;
      case "changed":
        room?.changed();
        break;
      case "save":
        void (room?.flush() ?? Promise.resolve()).then(() => this.post(`saved:${p.id}`, () => ({ t: "saved", id: p.id }), true));
        break;
      case "saved":
        this.asked.get(p.id)?.(from);
        break;
      case "recheck":
        void this.recheckHere(p.userId);
        break;
      case "disconnect":
        this.disconnectHere(p.userId);
        break;
    }
  }

  // ── For the rest of the server ──

  /** After a recorded change: whoever has the finding or the report open sees it at once. */
  changed(a: { findingId?: string | null; engagementId?: string | null }) {
    for (const id of [a.findingId && `finding:${a.findingId}`, a.engagementId && `report:${a.engagementId}`]) {
      if (!id) continue;
      this.rooms.get(id)?.changed();
      if (this.shared(id)) this.post(`changed:${id}`, () => ({ t: "changed", room: id }));
    }
  }

  private people(id: string): Person[] {
    return [...(this.rooms.get(id)?.peers.values() ?? [])].map((st) => ({ id: st.user.id, name: st.user.name }));
  }

  /** Who is in a room right now, on any server. */
  presence(id: string): Person[] {
    const all = [...this.people(id), ...[...this.elsewhere.values()].flatMap((rooms) => rooms.get(id) ?? [])];
    return [...new Map(all.map((p) => [p.id, p])).values()];
  }

  /** Write pending edits of a room, wherever they are (before reading its JSON for a report, a version, AI). */
  async flush(id: string) {
    await Promise.all([this.rooms.get(id)?.flush(), this.savedElsewhere(id)]);
  }

  private async savedElsewhere(room: string) {
    const left = new Set([...this.elsewhere].filter(([server, rooms]) => rooms.has(room) && this.servers.answers(server)).map(([server]) => server));
    if (!left.size) return;
    const id = `${this.servers.id}:${++this.lastAsked}`;
    await new Promise<void>((done) => {
      const timer = setTimeout(() => {
        // Not waited for again until it is heard.
        for (const server of left) this.servers.tookTooLong(server);
        done();
      }, SAVE_ELSEWHERE_MS);
      this.asked.set(id, (server) => {
        left.delete(server);
        if (left.size) return;
        clearTimeout(timer);
        done();
      });
      this.post(`save:${id}`, () => ({ t: "save", room, id }), true);
    });
    this.asked.delete(id);
  }

  /**
   * Write a fragment from outside the editors, through the live document: everyone who has
   * it open sees it at once, on every server.
   */
  async replace(id: string, name: string, json: DocNode, userId: string | null) {
    const content = normalizeDocument(json);
    await this.inside(id, async (room) => {
      await room.loaded;
      // What others are still writing has to be there, or it would stay beside the new text.
      await this.savedElsewhere(id);
      await room.flush(true);
      room.replace(name, content, userId);
      await room.flush();
    });
  }

  /**
   * Change a text from outside the editors in one go with everything else about it, and only
   * when it may be: `edit` looks at it while nobody else can write or decide. Everyone who
   * has it open sees it when it is saved. Null: it was deleted, or locked away.
   */
  change<T>(id: string, edit: Edit<T>): Promise<{ result: T } | null> {
    return this.inside(id, async (room) => {
      // What others are still writing has to be there: the edit is about the text as it is.
      await room.loaded;
      await this.savedElsewhere(id);
      return room.change(edit);
    });
  }

  private async recheckHere(userId?: string | null) {
    await Promise.all([...this.rooms.values()].map((r) => r.recheck(userId)));
  }

  /** After something changed about who may do what. Otherwise it is noticed within half a minute. */
  async recheck(userId?: string) {
    this.post(`recheck:${userId ?? ""}`, () => ({ t: "recheck", userId: userId ?? null }), true);
    await this.recheckHere(userId);
  }

  private disconnectHere(userId: string) {
    for (const r of this.rooms.values()) r.revoke(userId);
  }

  /** After ending sessions. Where they are still signed in, the browser gets a new ticket and connects again. */
  disconnect(userId: string) {
    this.post(`disconnect:${userId}`, () => ({ t: "disconnect", userId }), true);
    this.disconnectHere(userId);
  }
}

export const collabRooms = new Rooms((on) => openChannel("flawtrail_live", on));

export const replaceFragment = (room: string, name: string, json: DocNode, userId: string | null): Promise<void> => collabRooms.replace(room, name, json, userId);
