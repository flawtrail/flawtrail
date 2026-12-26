import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Database, Network, ROOM, browser, doc, rights, stubServer } from "./live";

// Live editing on several web servers with one database. Messages between them get lost,
// connections break and servers die; text never goes missing and never comes twice.

type Rooms = import("../server/utils/collab").Rooms;
let db: Database;
let net: Network;
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Wait for something that takes a few messages. */
const meanwhile = async (work: Promise<unknown>) => {
  await after(100);
  await work;
};

/** A web server of its own: nothing in its memory is shared with another. */
async function server(name: string): Promise<Rooms> {
  vi.resetModules();
  vi.doMock("../server/utils/collab-store", async (original) => ({ ...(await original<object>()), storeOf: () => db.store(name) }));
  const { Rooms } = await import("../server/utils/collab");
  const rooms = new Rooms(net.open(name));
  rooms.start();
  return rooms;
}

/** Not stopped, dead: it doesn't save, and says nothing. */
function kill(name: string, ...connected: ReturnType<typeof browser>[]) {
  db.dead.add(name);
  net.cut(name);
  const { arrives } = net;
  net.arrives = (to, from) => from !== name && arrives(to, from);
  for (const b of connected) b.drop();
}

let one: Rooms;
let two: Rooms;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  stubServer();
  db = new Database();
  net = new Network();
  one = await server("one");
  two = await server("two");
  await after(500);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a text that is open on two servers", () => {
  it("is the same for everybody within a moment, and in the database once", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(200);
    ann.write("From one");
    bob.write("From two");
    await after(100);
    expect(ann.lines()).toEqual(bob.lines());
    expect([...ann.lines()].sort()).toEqual(["From one", "From two", "The original"]);
    await after(10_000);
    expect(db.lines()).toEqual(ann.lines());
    expect(ann.saved.at(-1)).toEqual([1, ann.sent]);
    expect(bob.saved.at(-1)).toEqual([1, bob.sent]);
    expect(new Set(db.editors)).toEqual(new Set(["ann", "bob"]));
  });

  it("starts from the same document when both open it for the first time at the same moment", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await Promise.all([ann.open(one), bob.open(two)]);
    await after(20_000);
    expect(ann.lines()).toEqual(["The original"]);
    expect(bob.lines()).toEqual(["The original"]);
    expect(db.lines()).toEqual(["The original"]);
  });

  it("shows who is there and where they write, and only while they are", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(200);
    expect(ann.others()).toEqual(["bob"]);
    expect(bob.others()).toEqual(["ann"]);
    expect(one.presence(ROOM).map((p) => p.id).sort()).toEqual(["ann", "bob"]);
    expect(two.presence(ROOM).map((p) => p.id).sort()).toEqual(["ann", "bob"]);
    // Heartbeats go across too: nobody disappears for being quiet.
    await after(3 * 60_000);
    expect(ann.others()).toEqual(["bob"]);
    bob.drop();
    await after(200);
    expect(ann.others()).toEqual([]);
    expect(one.presence(ROOM).map((p) => p.id)).toEqual(["ann"]);
  });

  it("is written before somebody reads it on the server where it isn't open", async () => {
    const ann = browser("ann");
    await ann.open(one);
    await after(200);
    ann.write("For the PDF");
    await meanwhile(two.flush(ROOM));
    expect(db.lines()).toContain("For the PDF");
  });

  it("can be replaced from a server where it isn't open, with what somebody was still writing", async () => {
    const ann = browser("ann");
    await ann.open(one);
    await after(200);
    ann.write("Gone with the rest");
    await meanwhile(two.replace(ROOM, "description", doc("An earlier version"), "bob"));
    await after(200);
    expect(ann.lines()).toEqual(["An earlier version"]);
    expect(db.lines()).toEqual(["An earlier version"]);
    expect(db.editors.at(-1)).toBe("bob");
    await after(20_000);
    expect(db.lines()).toEqual(["An earlier version"]);
  });

  it("takes what was written beside it once, and shows it everywhere", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(5000);
    db.text = { ...db.text, impact: doc("Changed by the API", "In two lines") };
    ann.write("By Ann");
    await after(1500);
    expect(bob.lines("impact")).toEqual(["Changed by the API", "In two lines"]);
    bob.write("By Bob");
    await after(20_000);
    for (const p of [ann, bob]) expect(p.lines("impact")).toEqual(["Changed by the API", "In two lines"]);
    expect(db.lines("impact")).toEqual(["Changed by the API", "In two lines"]);
  });

  it("closes everywhere for whoever signed out or lost a right", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(one);
    await after(200);
    two.disconnect("ann");
    await after(50);
    expect([ann.closed, bob.closed]).toEqual([4403, 0]);
    rights.set("bob", { canEdit: false });
    await two.recheck("bob");
    await after(50);
    expect(bob.closed).toBe(4403);
  });

  it("tells everybody to fetch what changed beside it", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(200);
    two.changed({ findingId: "finding00001" });
    await after(100);
    expect([ann.changed, bob.changed]).toEqual([1, 1]);
  });

  it("takes a few messages, however many write", async () => {
    const people = Array.from({ length: 10 }, (_, i) => browser(i % 2 ? "ann" : "bob"));
    for (const p of people) await p.open(one);
    await browser("carol").open(two);
    await after(500);
    net.sent.length = 0;
    for (let i = 0; i < 100; i++) {
      for (const p of people) p.write("x");
      await after(100);
    }
    expect(net.sent.length / 10).toBeLessThan(25);
  });
});

describe("when a server dies", () => {
  it("its text is saved by the other one, and its people disappear", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(5000);
    ann.write("In the middle of a sent");
    await after(60);
    kill("one", ann);
    expect(db.lines()).not.toContain("In the middle of a sent");
    await after(12_000);
    expect(db.lines()).toContain("In the middle of a sent");
    expect(db.editors.at(-1)).toBe("ann");
    await after(10_000);
    expect(bob.others()).toEqual([]);
    expect(two.presence(ROOM).map((p) => p.id)).toEqual(["bob"]);
  });

  it("whoever was connected to it goes on at the other one, with what they wrote meanwhile", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(5000);
    ann.write("Heard");
    await after(60);
    kill("one", ann);
    ann.write("Written while offline");
    await after(1000);
    ann.saved.length = 0;
    await ann.open(two);
    // Two got the first from one, but the database didn't: it isn't saved yet.
    expect(ann.saved).toEqual([]);
    await after(100);
    expect(bob.lines()).toEqual(["The original", "Heard", "Written while offline"]);
    expect(bob.others()).toEqual(["ann"]);
    await after(3000);
    expect(ann.saved.at(-1)).toEqual([1, ann.sent]);
    expect(db.lines()).toEqual(bob.lines());
    // The server that died is noticed later. Ann is here, so she stays.
    await after(30_000);
    expect(bob.others()).toEqual(["ann"]);
  });

  it("nobody waits for it more than once", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(200);
    kill("one", ann);
    let done = 0;
    void two.flush(ROOM).then(() => done++);
    await after(2900);
    expect(done).toBe(0);
    await after(200);
    expect(done).toBe(1);
    void two.flush(ROOM).then(() => done++);
    await after(10);
    expect(done).toBe(2);
  });
});

describe("when a server stops", () => {
  it("everything is written, and the others know at once", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(200);
    ann.write("Just before");
    await meanwhile(one.stop());
    expect(db.lines()).toContain("Just before");
    expect(bob.others()).toEqual([]);
  });
});

describe("when messages get lost", () => {
  it("what was missed is asked for at the next one", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(5000);
    net.arrives = (to) => to !== "two";
    ann.write("Lost");
    await after(100);
    net.arrives = () => true;
    expect(bob.lines()).not.toContain("Lost");
    ann.write("Heard");
    await after(100);
    expect(bob.lines()).toEqual(["The original", "Lost", "Heard"]);
  });

  it("what was said while the connection was gone arrives when it is back", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(5000);
    const [listener] = net.cut("two");
    ann.write("Meanwhile");
    bob.write("Here too");
    await after(500);
    expect(bob.lines()).not.toContain("Meanwhile");
    net.mend("two", listener!);
    await after(100);
    expect([...bob.lines()].sort()).toEqual(["Here too", "Meanwhile", "The original"]);
    expect(ann.lines()).toEqual(bob.lines());
    await after(2 * 60_000);
    expect(db.lines()).toEqual(bob.lines());
  });

  it("also when it was gone for both", async () => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(5000);
    const [[a], [b]] = [net.cut("one"), net.cut("two")];
    ann.write("Meanwhile");
    bob.write("Here too");
    await after(500);
    net.mend("one", a!);
    net.mend("two", b!);
    await after(200);
    expect([...bob.lines()].sort()).toEqual(["Here too", "Meanwhile", "The original"]);
    expect(ann.lines()).toEqual(bob.lines());
  });

  it.each([["one", "two"], ["two", "one"]])("and one comes back before the other: %s, then %s", async (first, second) => {
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    await after(500);
    // The database started again. Whoever is back first asks what is open, and nobody hears it.
    const gone = new Map(["one", "two"].map((name) => [name, net.cut(name)[0]!]));
    await after(300);
    net.mend(first, gone.get(first)!);
    await after(300);
    net.mend(second, gone.get(second)!);
    await after(300);
    ann.write("From one");
    bob.write("From two");
    // Sooner than anything is saved: from server to server, and not over the database.
    await after(150);
    expect(ann.lines()).toHaveLength(3);
    expect(bob.lines()).toEqual(ann.lines());
    expect(two.shared(ROOM) && one.shared(ROOM)).toBe(true);
  });

  it("the database is enough when no message ever arrives", async () => {
    net.arrives = () => false;
    await after(30_000);
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    ann.write("From one");
    bob.write("From two");
    await after(12_000);
    expect([...ann.lines()].sort()).toEqual(["From one", "From two", "The original"]);
    expect(bob.lines()).toEqual(ann.lines());
    expect(db.lines()).toEqual(ann.lines());
  });

  it("the database is enough when only one of them can't hear", async () => {
    net.arrives = (to) => to !== "two";
    await after(30_000);
    const [ann, bob] = [browser("ann"), browser("bob")];
    await ann.open(one);
    await bob.open(two);
    ann.write("From one");
    bob.write("From two");
    await after(15_000);
    expect([...ann.lines()].sort()).toEqual(["From one", "From two", "The original"]);
    expect(bob.lines()).toEqual(ann.lines());
  });
});

/** The same every time for the same number. */
function dice(seed: number) {
  let a = seed * 2654435761;
  return (n: number) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

describe("whatever happens in whatever order", () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))("nothing is lost and nothing comes twice (%i)", async (seed) => {
    const roll = dice(seed);
    // Seconds of writing, moving, losing messages, losing connections and a database that refuses.
    const servers = { one, two };
    const home = (n: number) => (n ? "one" : "two") as "one" | "two";
    const people = [browser("ann"), browser("bob"), browser("carol")];
    const at = people.map((_, i) => home(i % 2));
    const written = new Set<string>();
    const removed = new Set<string>();
    const cut = new Map<"one" | "two", Parameters<Network["mend"]>[1]>();
    const mend = (names = [...cut.keys()]) => {
      for (const name of names) net.mend(name, cut.get(name)!);
      for (const name of names) cut.delete(name);
    };
    // Both at once, before there is a state.
    await Promise.all(people.map((p, i) => p.open(servers[at[i]!])));
    for (let step = 0; step < 120; step++) {
      const i = roll(people.length);
      const p = people[i]!;
      switch (roll(12)) {
        case 0: {
          // Somebody's connection ends, and the balancer picks a server.
          p.drop();
          at[i] = home(roll(2));
          await p.open(servers[at[i]]).catch(() => undefined);
          break;
        }
        case 1:
          net.arrives = roll(2) ? () => true : () => roll(3) > 0;
          break;
        case 2:
          // Not always both at once.
          mend(roll(2) ? undefined : [...cut.keys()].slice(0, 1));
          break;
        case 3: {
          const name = home(roll(2));
          for (const listener of net.cut(name)) cut.set(name, listener);
          break;
        }
        case 4:
          db.before = roll(3) ? () => undefined : (what) => {
            if (what === "write") throw new Error("not now");
          };
          break;
        case 5: {
          // Take a line out that is there.
          const lines = p.lines();
          const n = roll(lines.length || 1);
          if (lines[n] && lines[n] !== "The original") {
            p.y.getXmlFragment("description").delete(n, 1);
            removed.add(lines[n]);
          }
          break;
        }
        default: {
          const text = `${seed}.${step}`;
          written.add(text);
          p.write(text, "description", roll(p.lines().length + 1));
        }
      }
      await after(roll(4) ? roll(120) : roll(4000));
    }
    db.before = () => undefined;
    net.arrives = () => true;
    mend();
    // Whoever couldn't get in tries again.
    for (const [i, p] of people.entries()) {
      p.drop();
      await p.open(servers[at[i]!]);
    }
    await after(40_000);
    const expected = ["The original", ...[...written].filter((t) => !removed.has(t))].sort();
    for (const p of people) expect([...p.lines()].sort()).toEqual(expected);
    expect(people[1]!.lines()).toEqual(people[0]!.lines());
    expect(db.lines()).toEqual(people[0]!.lines());
    expect(people.map((p) => p.saved.at(-1)?.[0])).toEqual([1, 1, 1]);
  });
});
