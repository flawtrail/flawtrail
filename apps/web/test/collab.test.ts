import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import * as encoding from "lib0/encoding";
import * as awarenessProtocol from "y-protocols/awareness";
import { Database, Network, ROOM, browser, doc, rights, stubServer } from "./live";

// The server side of live editing on one server, with a database that is slow, away or
// says no. Several servers: collab-servers.test.ts.

const db = vi.hoisted(() => ({ now: null as unknown as Database }));
vi.mock("../server/utils/collab-store", async (original) => ({ ...(await original<object>()), storeOf: () => db.now.store("one") }));

let rooms: import("../server/utils/collab").Rooms;
let net: Network;
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  stubServer();
  db.now = new Database();
  net = new Network();
  const { Rooms } = await import("../server/utils/collab");
  rooms = new Rooms(net.open("one"));
  rooms.start();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a websocket", () => {
  it("opens at one address, and at no other", async () => {
    const { onlyCollab } = await import("../server/utils/collab");
    const refused = (url: string) => {
      try {
        return onlyCollab({ url }) ?? 0;
      } catch (e) {
        return (e as Response).status;
      }
    };
    for (const url of ["http://app/collab", "https://app/collab?ticket=x"]) expect(refused(url), url).toBe(0);
    for (const url of ["http://app/", "http://app/x", "http://app/api/me", "http://app/collab/", "http://app//collab", "http://apphttp://app/collab"]) expect(refused(url), url).toBe(404);
    for (const url of ["http://[/collab", "http:///"]) expect(refused(url), url).toBe(400);
  });
});

describe("how much a live text takes", () => {
  const MB = 1024 * 1024;

  it("closes for whoever writes more than it holds, and keeps what was there", async () => {
    const ann = browser("ann");
    const bob = browser("bob");
    await Promise.all([ann.open(rooms), bob.open(rooms)]);
    ann.write("Short");
    bob.write("x".repeat(9 * MB));
    expect([ann.closed, bob.closed]).toEqual([0, 4413]);
    await after(3000);
    expect(db.now.lines()).toEqual(["The original", "Short"]);
    expect(ann.lines()).toEqual(["The original", "Short"]);
  });

  it("doesn't count what was taken out again", async () => {
    const ann = browser("ann");
    await ann.open(rooms);
    for (let i = 0; i < 4; i++) {
      ann.write("x".repeat(3 * MB));
      const f = ann.y.getXmlFragment("description");
      f.delete(f.length - 1, 1);
    }
    ann.write("Still here");
    await after(3000);
    expect(ann.closed).toBe(0);
    expect(db.now.lines()).toEqual(["The original", "Still here"]);
  });

  it("holds little in a demo, also of many texts together", async () => {
    vi.stubEnv("DEMO", "true");
    const small = browser("ann");
    await small.open(rooms);
    small.write("x".repeat(600 * 1024));
    expect(small.closed).toBe(4413);
    const closed: number[] = [];
    for (let i = 0; i < 12; i++) {
      const b = browser("bob");
      await b.open(rooms, `finding:finding0000${(i + 10).toString(36)}`);
      b.write("x".repeat(400 * 1024));
      closed.push(b.closed);
    }
    // Ten of them are four megabytes.
    expect(closed).toEqual([...Array(10).fill(0), 4413, 4413]);
  });

  it("keeps no more of what comes before the text is there", async () => {
    db.now.before = () => new Promise(() => undefined);
    const ann = browser("ann");
    void ann.open(rooms);
    await after(1);
    for (let i = 0; i < 3; i++) ann.send((enc) => encoding.writeUint8Array(enc, new Uint8Array(3 * MB)));
    expect(ann.closed).toBe(4500);
  });

  it("shows one cursor for each tab, not thousands", async () => {
    const cursors = (n: number, size = 1) => (enc: encoding.Encoder) => {
      const all = new awarenessProtocol.Awareness(new Y.Doc());
      for (let id = 1; id <= n; id++) all.states.set(id, { user: "x".repeat(size) }), all.meta.set(id, { clock: 1, lastUpdated: 0 });
      encoding.writeVarUint(enc, 1);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(all, [...Array(n)].map((_, i) => i + 1)));
      all.destroy();
    };
    const [ann, bob, carol] = [browser("ann"), browser("bob"), browser("carol")];
    for (const b of [ann, bob, carol]) await b.open(rooms);
    ann.send(cursors(1));
    bob.send(cursors(50));
    carol.send(cursors(1, 10_000));
    expect([ann.closed, bob.closed, carol.closed]).toEqual([0, 4413, 4413]);
  });

  it("shows everybody under their own name, wherever only they put their cursor", async () => {
    const [ann, bob, carol] = [browser("ann"), browser("bob"), browser("carol")];
    for (const b of [ann, bob, carol]) await b.open(rooms);
    const say = (cursor: number, state: object | null) =>
      bob.send((enc) => {
        const update = encoding.createEncoder();
        for (const n of [1, cursor, 99]) encoding.writeVarUint(update, n);
        encoding.writeVarString(update, JSON.stringify(state));
        encoding.writeVarUint(enc, 1);
        encoding.writeVarUint8Array(enc, encoding.toUint8Array(update));
      });
    const seen = (cursor: number) => carol.awareness.getStates().get(cursor);
    say(bob.y.clientID, { user: { id: "ann", name: "Ann", color: "red;position:fixed" }, cursor: 5 });
    expect(seen(bob.y.clientID)).toEqual({ user: { id: "bob", name: "bob" }, cursor: 5 });
    say(bob.y.clientID + 1, { user: { color: "#1f5a6e" } });
    expect(seen(bob.y.clientID + 1)).toEqual({ user: { id: "bob", name: "bob", color: "#1f5a6e" } });
    for (const state of [{ user: { id: "ann" }, cursor: 7 }, null]) {
      say(ann.y.clientID, state);
      expect(seen(ann.y.clientID)).toEqual({ user: { id: "ann", name: "ann" } });
    }
    expect(bob.closed).toBe(0);
  });

  it("isn't asked for the whole text again and again", async () => {
    const ann = browser("ann");
    await ann.open(rooms);
    for (let i = 0; i < 30; i++) ann.send((enc) => encoding.writeVarUint(enc, 3));
    expect(ann.closed).toBe(4413);
  });
});

describe("a live text", () => {
  it("lets nobody in before it is loaded, so an empty one is never saved over it", async () => {
    let loaded!: () => void;
    db.now.before = (what) => (what === "read" ? new Promise<void>((r) => (loaded = r)) : undefined);
    const ann = browser("ann");
    const joined = ann.open(rooms);
    await after(10);
    ann.write("Too early");
    await after(8000);
    expect(ann.synced).toBe(false);
    expect(db.now.lines()).toEqual(["The original"]);

    loaded();
    await joined;
    expect(ann.synced).toBe(true);
    await after(8000);
    expect(db.now.lines().sort()).toEqual(["The original", "Too early"]);
    expect(db.now.lines("impact")).toEqual(["Impact"]);
  });

  it("is loaded again for the next one when it failed", async () => {
    let tries = 0;
    db.now.before = (what) => {
      if (what === "read" && ++tries === 1) throw new Error("timeout");
    };
    await expect(browser("ann").open(rooms)).rejects.toThrow("timeout");
    const ann = browser("ann");
    await ann.open(rooms);
    expect(ann.synced).toBe(true);
  });

  it("lets nobody in either while what it starts from can't be stored", async () => {
    db.now.before = (what) => {
      if (what === "write") throw new Error("read only");
    };
    await expect(browser("ann").open(rooms)).rejects.toThrow("read only");
    expect(rooms.get(ROOM)).toBeUndefined();
  });

  it("says it is saved when the database has it, and not before", async () => {
    const ann = browser("ann");
    await ann.open(rooms);
    await after(3000);
    ann.saved.length = 0;
    ann.write("One");
    expect(ann.saved).toEqual([]);
    let saved!: () => void;
    db.now.before = () => new Promise<void>((r) => (saved = r));
    await after(1300);
    ann.write("Two");
    const one = ann.sent - 1;
    saved();
    await after(0);
    // The second one came while the first was being saved.
    expect(ann.saved.filter(([ok, upTo]) => ok && upTo > one)).toEqual([]);
    db.now.before = () => undefined;
    await after(3000);
    expect(ann.saved.at(-1)).toEqual([1, ann.sent]);
    expect(db.now.lines()).toEqual(["The original", "One", "Two"]);
  });

  it("says so when it can't be saved, and keeps it until it can, also when everybody left", async () => {
    const ann = browser("ann");
    await ann.open(rooms);
    await after(3000);
    db.now.before = () => {
      throw new Error("the database is away");
    };
    ann.write("Not lost");
    await after(2000);
    expect(ann.saved.at(-1)![0]).toBe(0);
    ann.drop();
    await after(5 * 60_000);
    expect(db.now.lines()).not.toContain("Not lost");
    db.now.before = () => undefined;
    await after(10_000);
    expect(db.now.lines()).toContain("Not lost");
    expect(db.now.editors).toEqual(["ann"]);
    await after(10 * 60_000);
    expect(rooms.get(ROOM)).toBeUndefined();
  });

  it("never says it is saved when it was deleted", async () => {
    const ann = browser("ann");
    await ann.open(rooms);
    await after(3000);
    ann.saved.length = 0;
    db.now.deleted = true;
    ann.write("Too late");
    await after(10_000);
    expect(ann.saved).toEqual([]);
  });

  it("is saved for everybody who waits for that, not only for the first one", async () => {
    const ann = browser("ann");
    await ann.open(rooms);
    const saves: (() => void)[] = [];
    db.now.before = () => new Promise<void>((r) => saves.push(r));
    ann.write("Before");
    void rooms.flush(ROOM);
    await after(50);
    ann.write("For the PDF");
    const seen: string[][] = [];
    const readers = [1, 2, 3].map(() => rooms.flush(ROOM).then(() => seen.push(db.now.lines())));
    await after(50);
    saves.shift()!();
    await after(50);
    expect(seen).toEqual([]);
    saves.shift()!();
    await Promise.all(readers);
    expect(seen.every((lines) => lines.includes("For the PDF"))).toBe(true);
  });

  it("closes for whoever lost a right, at once or within half a minute", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await Promise.all([ann.open(rooms), bob.open(rooms)]);
    rights.set("ann", { canEdit: false });
    await rooms.recheck();
    expect([ann.closed, bob.closed]).toEqual([4403, 0]);
    rights.delete("bob");
    await after(31_000);
    expect(bob.closed).toBe(4403);
    bob.write("After that");
    await after(8000);
    expect(db.now.lines()).not.toContain("After that");
  });

  it("asks again when a ticket is used", async () => {
    rights.delete("ann");
    rights.set("bob", { canEdit: false });
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(rooms);
    expect([ann.closed, ann.synced]).toEqual([4403, false]);
    await bob.open(rooms);
    bob.write("Only reading");
    await after(8000);
    expect(bob.synced).toBe(true);
    expect(db.now.lines()).not.toContain("Only reading");
  });

  it("keeps everybody while the database is away for a moment", async () => {
    const ann = browser("ann");
    await ann.open(rooms);
    vi.stubGlobal("userOfSession", async () => {
      throw new Error("timeout");
    });
    await rooms.recheck();
    expect(ann.closed).toBe(0);
  });

  it("knows who put an earlier version back", async () => {
    const ann = browser("ann");
    await ann.open(rooms);
    ann.write("By Ann");
    await after(3000);
    expect(db.now.editors).toEqual(["ann"]);
    await rooms.replace(ROOM, "description", doc("The original"), "carol");
    expect(db.now.editors).toEqual(["ann", "carol"]);
    expect(ann.lines()).toEqual(["The original"]);
  });

  it("knows everybody who wrote since it was saved last", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await Promise.all([ann.open(rooms), bob.open(rooms)]);
    await after(3000);
    bob.write("Bob");
    ann.write("Ann", "impact");
    await after(3000);
    expect(db.now.editors).toEqual(["bob", "ann"]);
  });

  it("takes what was written beside it, except where somebody is writing", async () => {
    const ann = browser("ann");
    await ann.open(rooms);
    await after(3000);
    db.now.text = { ...db.now.text, description: doc("Changed by the API"), impact: doc("Changed too") };
    // Also when it takes two tries.
    db.now.before = (what) => {
      if (what === "write") throw new Error("not now");
    };
    ann.write("By Ann", "impact");
    await after(3000);
    db.now.before = () => undefined;
    await after(8000);
    expect(ann.lines()).toEqual(["Changed by the API"]);
    expect(db.now.lines("impact")).toEqual(["Impact", "By Ann"]);
    // It stays so, without anything else happening.
    const { writes } = db.now;
    await rooms.flush(ROOM);
    await after(60_000);
    expect(db.now.writes).toBe(writes);
  });

  it("tells nobody anything while there is no other server", async () => {
    const ann = browser("ann");
    await ann.open(rooms);
    await after(1000);
    net.sent.length = 0;
    for (let i = 0; i < 600; i++) {
      ann.write(String(i));
      await after(100);
    }
    rooms.disconnect("bob");
    // A sign of life every five seconds.
    expect(net.sent.length).toBeLessThanOrEqual(12);
    expect(Math.max(...net.sent.map((m) => m.bytes))).toBeLessThan(80);
  });
});
