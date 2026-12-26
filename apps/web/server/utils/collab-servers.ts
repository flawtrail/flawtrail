import { randomBytes } from "node:crypto";
import type { Channel, ChannelListener } from "@flawtrail/db";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import { z } from "zod";

// What the web servers tell each other about the texts that are open (utils/collab.ts).
//
// Nobody is told how many servers there are. Each says something every five seconds; one
// that was silent for a while is gone. What a server sends is numbered, so whoever missed
// a message notices at the next one, and asks. A message can therefore get lost without
// text getting lost.
//
// With one server there is nobody to tell, and only the sign of life goes out.

/** Raise it when a server of the version before could misread a message. */
const VERSION = 1;
/** Typing doesn't make a message per key. */
const BATCH_MS = 40;
const BEAT_MS = 5000;
const GONE_MS = 16_000;
/** A server hears itself too. After this long without, it hears nobody. */
const DEAF_MS = 12_000;
const RESTART_MS = 60_000;

const bytes = z.custom<Uint8Array>((v) => v instanceof Uint8Array);
const room = z.string().max(80);
const part = z.discriminatedUnion("t", [
  /** I am new to you, or missed something: say which texts you have open. What I have open comes with it. */
  z.object({ t: z.literal("hi") }),
  /** Who is in a text here. Null: it isn't open here any more. */
  z.object({ t: z.literal("here"), room, people: z.array(z.object({ id: z.string(), name: z.string() })).nullable() }),
  /** What I have of a text. Whoever has something else sends what is missing, and asks `back`. */
  z.object({ t: z.literal("ask"), room, vector: bytes, digest: z.string(), back: z.boolean() }),
  /** Edits, and who made them in which fields. */
  z.object({ t: z.literal("update"), room, data: bytes, by: z.array(z.tuple([z.string(), z.array(z.string())])) }),
  z.object({ t: z.literal("awareness"), room, data: bytes }),
  z.object({ t: z.literal("save"), room, id: z.string() }),
  z.object({ t: z.literal("saved"), id: z.string() }),
  z.object({ t: z.literal("changed"), room }),
  z.object({ t: z.literal("recheck"), userId: z.string().nullable() }),
  z.object({ t: z.literal("disconnect"), userId: z.string() }),
  z.object({ t: z.literal("bye") }),
]);
export type ServerPart = z.infer<typeof part>;

const envelope = z.object({ v: z.number(), from: z.string(), n: z.number(), deaf: z.boolean(), parts: z.array(z.unknown()) });

export interface ServerEvents {
  /** Say what is open here. Others may have missed it, or are new. */
  introduce(): void;
  /** Something another server says. */
  part(from: string, p: ServerPart): void;
  /** Some of what it said never arrived. It is asked to say again what it has open. */
  missed(server: string): void;
  gone(server: string): void;
}

interface Other {
  /** The number of its last message. */
  n: number;
  at: number;
  /** It didn't answer in time, and hasn't been heard since. */
  slow: boolean;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref?.());

export class Servers {
  readonly id = randomBytes(9).toString("base64url");
  private channel: Channel | null = null;
  private others = new Map<string, Other>();
  private outbox = new Map<string, () => ServerPart | null>();
  private n = 0;
  private heardMyself = 0;
  /** Since when something I said hasn't come back to me. */
  private unheardSince = 0;
  private restartedAt = 0;
  private warned = false;
  /** When a server was heard that can't be understood, or that can't hear. */
  private strangerAt = 0;
  private quiet = true;
  private sending: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private beating: ReturnType<typeof setInterval> | undefined;
  private stopped = false;

  constructor(
    private readonly open: (on: ChannelListener) => Channel,
    private readonly on: ServerEvents,
  ) {}

  start() {
    if (this.channel) return;
    this.channel = this.open({ listening: () => this.listening(), message: (data) => this.hear(data) });
    this.beating = setInterval(() => this.beat(), BEAT_MS);
    this.beating.unref?.();
  }

  /** Say goodbye, so the others don't have to find out. */
  async stop() {
    clearInterval(this.beating);
    if (!this.channel) return;
    this.outbox.set("bye", () => ({ t: "bye" }));
    await Promise.race([(this.sending ?? Promise.resolve()).then(() => this.send()), wait(2000)]);
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    await this.channel.close();
    this.channel = null;
  }

  get deaf() {
    return this.unheardSince > 0 && Date.now() - this.unheardSince > DEAF_MS;
  }

  /** There may be servers that can't be talked with. The database is what they have in common. */
  get blind() {
    return this.deaf || Date.now() - this.strangerAt < GONE_MS;
  }

  /** Whether waiting for its answer makes sense. */
  answers(server: string) {
    return this.others.get(server)?.slow === false;
  }

  tookTooLong(server: string) {
    const s = this.others.get(server);
    if (s) s.slow = true;
  }

  /**
   * Tell the others. `make` runs when it goes out: whatever is told under the same key
   * until then goes out once. `now` for what somebody waits for.
   */
  post(key: string, make: () => ServerPart | null, now = false) {
    if (!this.others.size || this.stopped) return;
    this.outbox.set(key, make);
    this.plan(now);
  }

  private plan(now = false) {
    if (this.sending || (this.timer && !now)) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.send(), now ? 0 : BATCH_MS);
  }

  private send(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.sending ??= this.deliver().finally(() => {
      this.sending = null;
      if (this.outbox.size && !this.stopped) this.plan();
    });
    return this.sending;
  }

  /** One message at a time and in order. The same one again until the database takes it; who has it already ignores it. */
  private async deliver() {
    const parts = [...this.outbox.values()].flatMap((make) => make() ?? []);
    this.outbox.clear();
    this.quiet = false;
    const n = ++this.n;
    const enc = encoding.createEncoder();
    encoding.writeAny(enc, { v: VERSION, from: this.id, n, deaf: this.deaf, parts });
    const data = encoding.toUint8Array(enc);
    for (let pause = 250; !this.stopped; pause = Math.min(5000, pause * 2)) {
      try {
        await this.channel?.send(data);
        break;
      } catch {
        await wait(pause);
      }
    }
    if (this.heardMyself < n) this.unheardSince ||= Date.now();
  }

  /**
   * Ask what the others have open, and say what is open here. Both, because somebody who asked
   * before this one was listening wasn't heard, and doesn't ask again.
   */
  private greet() {
    this.outbox.set("hi", () => ({ t: "hi" }));
    this.on.introduce();
    this.plan(true);
  }

  private listening() {
    // Nobody knows what was said while this one wasn't listening.
    for (const [id, s] of this.others) {
      s.n = -1;
      this.on.missed(id);
    }
    this.greet();
  }

  private hear(data: Uint8Array) {
    const e = envelope.parse(decoding.readAny(decoding.createDecoder(data)));
    const now = Date.now();
    if (e.from === this.id) {
      this.heardMyself = e.n;
      this.unheardSince = 0;
      this.warned = false;
      return;
    }
    if (e.v !== VERSION || e.deaf) this.strangerAt = now;
    if (e.v !== VERSION) return;
    let s = this.others.get(e.from);
    const met = !s;
    if (!s) this.others.set(e.from, (s = { n: -1, at: now, slow: false }));
    s.at = now;
    s.slow = false;
    if (e.n <= s.n) return;
    const missed = s.n >= 0 && e.n > s.n + 1;
    s.n = e.n;
    if (missed) this.on.missed(e.from);
    if (met || missed) this.greet();
    for (const raw of e.parts) {
      // A newer server may say things this one doesn't know yet.
      const p = part.safeParse(raw);
      if (!p.success) continue;
      if (p.data.t === "bye") this.left(e.from);
      else this.on.part(e.from, p.data);
    }
  }

  private left(id: string) {
    this.others.delete(id);
    this.on.gone(id);
  }

  private beat() {
    const now = Date.now();
    for (const [id, s] of this.others) if (now - s.at > GONE_MS) this.left(id);
    if (this.deaf && now - this.restartedAt > RESTART_MS) {
      this.restartedAt = now;
      if (!this.warned) console.warn("[servers] This server can't hear what others say over the database. That is fine when it is the only one. When it isn't: docs/OPERATIONS.md, \"Several web servers\".");
      this.warned = true;
      this.channel?.restart();
    }
    if (this.quiet) void this.send();
    this.quiet = true;
  }
}
