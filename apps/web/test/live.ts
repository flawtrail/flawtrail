import { vi } from "vitest";
import * as Y from "yjs";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import type { Peer } from "crossws";
import type { Channel, ChannelListener } from "@flawtrail/db";
import type { DocNode } from "@flawtrail/core";
import type { Rooms } from "../server/utils/collab";
import type { Change, Store, Stored } from "../server/utils/collab-store";
import { standIn } from "../../../packages/db/src/dev/stand-in";

// Web servers without the web: a database, the messages between servers and the browsers,
// each of which can be slow, lose something or go away.

export const doc = (...paragraphs: string[]): DocNode => ({ type: "doc", content: paragraphs.map((text) => ({ type: "paragraph", ...(text && { content: [{ type: "text", text }] }) })) }) as DocNode;
/** The paragraphs of a document, or of a fragment. */
export const linesOf = (json: unknown): string[] => ((json as DocNode).content ?? []).map((p) => (p.content ?? []).map((t) => t.text ?? "").join(""));
export const ROOM = "finding:finding00001";

/** One finding, and one lock on it, like the row has. */
export class Database {
  state: Uint8Array | null = null;
  text: Record<string, DocNode> = { description: doc("The original"), impact: doc("Impact"), steps: doc(""), recommendation: doc("") };
  editors: string[] = [];
  writes = 0;
  deleted = false;
  /** Runs while the row is locked. Throwing is the database saying no. */
  before: (what: "read" | "write", server: string) => Promise<void> | void = () => undefined;
  /** Servers that were killed don't write any more. */
  readonly dead = new Set<string>();
  private lock: Promise<unknown> = Promise.resolve();

  store(server: string): Store {
    const alive = () => {
      if (this.dead.has(server)) throw new Error("this server is dead");
    };
    const print = () => JSON.stringify([this.state && Buffer.from(this.state).toString("base64"), this.text]);
    return {
      locked: (work) => {
        const mine = this.lock.then(async () => {
          alive();
          const kept = { state: this.state, text: { ...this.text }, editors: [...this.editors] };
          try {
            const result = await work(
              this.deleted
                ? null
                : {
                    print: print(),
                    read: async (): Promise<Stored> => {
                      await this.before("read", server);
                      return { state: this.state, fragments: structuredClone(this.text) };
                    },
                    write: async (c: Change) => {
                      await this.before("write", server);
                      alive();
                      this.writes++;
                      this.state = c.state;
                      Object.assign(this.text, c.changed);
                      this.editors.push(...c.editors.map(([user]) => user));
                      return print();
                    },
                  },
            );
            return result;
          } catch (e) {
            Object.assign(this, kept);
            throw e;
          }
        });
        this.lock = mine.catch(() => undefined);
        return mine;
      },
    };
  }

  lines = (field = "description") => linesOf(this.text[field]);
}

/** LISTEN and NOTIFY. */
export class Network {
  sent: { from: ChannelListener; bytes: number }[] = [];
  /** Whether a message gets to a server. */
  arrives: (to: string, from: string) => boolean = () => true;
  private servers = new Map<ChannelListener, string>();

  open(name: string) {
    return (on: ChannelListener): Channel => {
      const listen = () => {
        this.servers.set(on, name);
        on.listening();
      };
      setTimeout(listen, 1);
      return {
        send: async (data) => {
          this.sent.push({ from: on, bytes: data.length });
          for (const [to, server] of this.servers) if (this.arrives(server, name)) setTimeout(() => this.servers.has(to) && to.message(data), 2);
        },
        restart: () => {
          this.servers.delete(on);
          setTimeout(listen, 10);
        },
        close: async () => void this.servers.delete(on),
      };
    };
  }

  /** The connection that listens breaks. Returns whose it was, to mend it with. */
  cut(name: string): ChannelListener[] {
    const gone = [...this.servers].filter(([, server]) => server === name).map(([on]) => on);
    for (const on of gone) this.servers.delete(on);
    return gone;
  }

  /** It is there again. */
  mend(name: string, on: ChannelListener) {
    this.servers.set(on, name);
    on.listening();
  }
}

/** A browser with a text open. It keeps what it has when it goes to another server. */
export function browser(who: string) {
  const y = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(y);
  awareness.setLocalStateField("user", { id: who });
  let at: { rooms: Rooms; peer: Peer } | null = null;
  const push = (write: (enc: encoding.Encoder) => void, edit = false) => {
    if (!at) return;
    if (edit) b.sent++;
    const enc = encoding.createEncoder();
    write(enc);
    at.rooms.handle(at.peer, encoding.toUint8Array(enc));
  };
  const show = () =>
    push((enc) => {
      encoding.writeVarUint(enc, 1);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(awareness, [y.clientID]));
    });
  const beat = () => {
    awareness.setLocalState(awareness.getLocalState());
    show();
  };
  setInterval(beat, 15_000);
  const b = {
    y,
    awareness,
    synced: false,
    closed: 0,
    saved: [] as [ok: number, upTo: number][],
    sent: 0,
    changed: 0,
    get peer() {
      return at!.peer;
    },
    /** Everybody whose cursor is here. */
    others: () => [...awareness.getStates()].filter(([id]) => id !== y.clientID).map(([, s]) => (s.user as { id: string }).id).sort(),
    lines: (field = "description") => y.getXmlFragment(field).toArray().map((p) => (p as Y.XmlElement).toArray().map((t) => (t as Y.XmlText).toString()).join("")),
    async open(rooms: Rooms, room = ROOM) {
      Object.assign(b, { sent: 0, closed: 0, synced: false });
      const peer = {
        close: (code: number) => {
          b.closed = code;
          rooms.leave(peer);
          if (at?.peer === peer) at = null;
        },
        terminate: () => undefined,
        send(data: Uint8Array) {
          if (at?.peer !== peer) return;
          const dec = decoding.createDecoder(data);
          const type = decoding.readVarUint(dec);
          if (type === 1) awarenessProtocol.applyAwarenessUpdate(awareness, decoding.readVarUint8Array(dec), peer);
          if (type === 4) b.changed++;
          if (type === 5) b.saved.push([decoding.readVarUint(dec), decoding.readVarUint(dec)]);
          if (type !== 0) return;
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, 0);
          if (syncProtocol.readSyncMessage(dec, enc, y, peer) === syncProtocol.messageYjsSyncStep2) b.synced = true;
          if (encoding.length(enc) > 1) push((to) => encoding.writeUint8Array(to, encoding.toUint8Array(enc)), true);
        },
      } as unknown as Peer;
      at = { rooms, peer };
      const joined = rooms.join({ room, sessionId: who }, peer);
      push((enc) => {
        encoding.writeVarUint(enc, 0);
        syncProtocol.writeSyncStep1(enc, y);
      });
      beat();
      await joined;
    },
    write(text: string, field = "description", where?: number) {
      const p = new Y.XmlElement("paragraph");
      p.insert(0, [new Y.XmlText(text)]);
      const f = y.getXmlFragment(field);
      f.insert(where ?? f.length, [p]);
    },
    /** Whatever somebody sends who didn't get it from our page. */
    send: (write: (enc: encoding.Encoder) => void) => push(write),
    /** The connection is gone; the page isn't. */
    drop() {
      const was = at;
      at = null;
      if (was) was.rooms.leave(was.peer);
      awarenessProtocol.removeAwarenessStates(awareness, [...awareness.getStates().keys()].filter((id) => id !== y.clientID), "dropped");
    },
  };
  y.on("update", (u: Uint8Array, origin: unknown) => {
    if (origin && origin === at?.peer) return;
    push((enc) => {
      encoding.writeVarUint(enc, 0);
      syncProtocol.writeUpdate(enc, u);
    }, true);
  });
  return b;
}

/** What each session may do. Nothing: signed out, or no access. */
export const rights = new Map<string, { canEdit: boolean }>();

export function stubServer() {
  rights.clear();
  for (const who of ["ann", "bob", "carol"]) rights.set(who, { canEdit: true });
  vi.stubGlobal("db", standIn({ Finding: [{}] }));
  vi.stubGlobal("userOfSession", async (id: string) => (rights.has(id) ? { id, name: id } : null));
  vi.stubGlobal("findingAccessFor", async (user: { id: string }) => ({ view: "full", ...rights.get(user.id)! }));
}
