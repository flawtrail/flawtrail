import { createHash, randomBytes, randomUUID } from "node:crypto";
import { RunBytes } from "@flawtrail/plugin-kit/bytes";
import { type KeyRing, KEYS_CALLS, makeKeys, publicKeys } from "@flawtrail/plugin-kit/keys";
import type { FakeRequest, FakeResponse } from "@flawtrail/plugin-kit/testing";

// The server that the page runs on, and the people who report something there,
// as docs/PROTOCOL.md in flawtrail/vdp describes them.

export const ADDRESS = "https://security.kelpie.example";
const START = "FTVDP1\n";
const sha = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");
type Files = { name: string; type?: string; data: Uint8Array | string }[];

const use = async <T>(ring: KeyRing, name: keyof typeof KEYS_CALLS, ...args: unknown[]): Promise<T> => {
  const bytes = new RunBytes();
  const given = await Promise.all(args.map((a) => (a instanceof Uint8Array ? bytes.hold(a) : a)));
  const answer = await (KEYS_CALLS[name].work as (s: unknown, a: unknown[]) => unknown)({ bytes, keys: () => ring }, given);
  const back = (v: unknown): unknown => (v && typeof v === "object" && "bytes" in v ? bytes.get(v as { bytes: string }) : v);
  return (answer && typeof answer === "object" && "content" in answer ? { ...answer, content: back(answer.content) } : back(answer)) as T;
};
const front = (purpose: string, about: string) => Buffer.from(`flawtrail-vdp/1 ${purpose}\0${about}\0`);
export async function sign(ring: KeyRing, purpose: string, about: string, content: Uint8Array): Promise<Buffer> {
  return Buffer.concat([Buffer.from(await use<string>(ring, "keys.sign", "k", Buffer.concat([front(purpose, about), content])), "hex"), content]);
}
const verify = (ring: KeyRing, signer: string, purpose: string, about: string, content: Uint8Array, signature: string) => use<boolean>(ring, "keys.verify", signer, Buffer.concat([front(purpose, about), content]), signature);

export function pack(letter: unknown, files: Files = []): Buffer {
  const data = files.map((x) => Buffer.from(x.data as string));
  const head = Buffer.from(JSON.stringify({ letter, files: files.map((x, i) => ({ name: x.name, type: x.type ?? "", size: data[i]!.length })) }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(head.length);
  return Buffer.concat([Buffer.from(START), length, head, ...data]);
}
export function unpack(data: Uint8Array): { letter: Record<string, unknown>; files: { name: string; type: string; data: Buffer }[] } {
  const all = Buffer.from(data);
  if (all.subarray(0, START.length).toString() !== START) throw new Error("not a parcel");
  let at = START.length + 4;
  const length = all.readUInt32BE(START.length);
  const head = JSON.parse(all.subarray(at, (at += length)).toString()) as { letter: Record<string, unknown>; files: { name: string; type: string; size: number }[] };
  const files = head.files.map((x) => ({ name: x.name, type: x.type, data: all.subarray(at, (at += x.size)) }));
  if (at !== all.length) throw new Error("there is more in it");
  return { letter: head.letter, files };
}

interface Box {
  number: string;
  waiting: { id: string; at: string; data: Uint8Array; first: boolean }[];
  answers: Uint8Array[];
}

/** One server. `site.owner` has to be the plugin's signing key. */
export async function site(owner: KeyRing) {
  const keys = await publicKeys(owner);
  const boxes = new Map<string, Box>();
  let reports = 0;
  const it = {
    owner: keys.signing,
    /** What a visitor gets. Change them to be somebody who took over the server. */
    key: `# signed\n${keys.encryption}\n`,
    form: `<main data-key="${keys.encryption}" data-owner="${keys.signing}">`,
    published: null as string | null,
    sent: null as Uint8Array | null,
    previews: [] as ReturnType<typeof unpack>[],
    boxes,
    /** Answers instead of the server, when it gives something. */
    instead: undefined as ((r: FakeRequest) => FakeResponse | undefined) | undefined,
    received: [] as string[],
    async fetch(r: FakeRequest): Promise<FakeResponse> {
      return it.instead?.(r) ?? it.answer(r);
    },
    async answer(r: FakeRequest): Promise<FakeResponse> {
      const url = new URL(r.url);
      const refuse = (status: number, error: string, message = error): FakeResponse => ({ status, body: { error, message } });
      if (url.origin !== ADDRESS) return refuse(500, "elsewhere");
      if (url.pathname === "/key.txt") return { body: it.key };
      if (url.pathname === "/report") return { status: 302, headers: { location: "/en/report" } };
      if (url.pathname === "/en/report") return { body: it.form };
      const body = r.bytes ?? Buffer.from(r.body ?? "");
      const [scheme, at = "", once = "", hash = "", signature = ""] = (r.headers.authorization ?? "").split(" ");
      const about = `${ADDRESS} ${r.method} ${url.pathname} ${at} ${once}`;
      if (scheme !== "Flawtrail" || hash !== sha(body) || !/^[\w-]{16,64}$/.test(once) || Math.abs(Date.now() - Date.parse(at)) > 300_000 || !(await verify(owner, it.owner, "desk", about, Buffer.from(hash), signature))) return refuse(401, "signature");
      const [, , , what, name = "", id = ""] = url.pathname.split("/");
      const box = boxes.get(name);
      if (what === "status") return { body: { version: "0.1.0", address: ADDRESS, key: keys.encryption, published: it.published, waiting: [...boxes].flatMap(([b, x]) => x.waiting.map((w) => ({ box: b, number: x.number, id: w.id, at: w.at, size: w.data.length, first: w.first }))) } };
      if (what === "page" && r.method === "GET") return it.sent ? { body: it.sent } : refuse(404, "missing");
      if (what === "page" || what === "preview") {
        const content = what === "page" ? body.subarray(64) : body;
        if (what === "page" && !(await verify(owner, it.owner, "page", ADDRESS, content, Buffer.from(body.subarray(0, 64)).toString("hex")))) return refuse(400, "page", "Not signed by OWNER.");
        const said = unpack(content);
        const page = said.files.find((x) => x.name === "page.yaml")!.data.toString();
        if (page.includes("nonsense")) return refuse(400, "page", "page.yaml, line 3: nonsense isn't a setting.");
        if (what === "preview") {
          it.previews.push(said);
          return { body: (said.letter.show as { page: string }).page === "data" ? { page: page.startsWith("{") ? JSON.parse(page) : { name: "Kelpie Pay", languages: ["en"], scope: [{ asset: "app.kelpie.example" }] } } : "<!doctype html><h1>Found a vulnerability?</h1>" };
        }
        it.sent = body;
        it.published = String(said.letter.at);
        return { body: { version: sha(body).slice(0, 12) } };
      }
      if (what !== "boxes" || !box) return refuse(404, "missing", "Not found.");
      if (r.method === "POST") return (box.answers.push(body), { status: 201, body: { ok: true } });
      if (r.method === "GET") return ((w) => (w ? { body: w.data } : refuse(404, "missing")))(box.waiting.find((w) => w.id === id));
      if (r.method === "DELETE" && id) return ((box.waiting = box.waiting.filter((w) => w.id !== id)), it.received.push(id), { body: { ok: true } });
      return (boxes.delete(name), { body: { ok: true } });
    },
  };

  /** Somebody with a browser. */
  async function reporter() {
    const ring = await makeKeys();
    const mine = await publicKeys(ring);
    const letters = "0123456789abcdefghjkmnpqrstvwxyz";
    const box = [...randomBytes(16)].map((x) => letters[x % 32]).join("");
    let n = 0;
    const me = {
      box,
      ring,
      seen: 0,
      /** `as`: another who signs it. `to`: another it is encrypted for. Gives the id that the server puts on it, which isn't the one of the letter. */
      async send(letter: Record<string, unknown>, files: Files = [], { purpose, as = ring, to = keys.encryption, at = new Date().toISOString() }: { purpose?: string; as?: KeyRing; to?: string; at?: string } = {}): Promise<string> {
        const id = randomUUID();
        const whole = { v: 1, id, n: ++n, seen: me.seen, box, at, ...letter };
        const all = await sign(as, purpose ?? (letter.kind === "report" ? "report" : "reply"), `${box} ${to}`, pack(whole, files));
        const data = await use<Uint8Array>(ring, "keys.encrypt", to, all);
        const there = boxes.get(box) ?? { number: `KP-2026-${String(++reports).padStart(3, "0")}`, waiting: [], answers: [] };
        boxes.set(box, there);
        const envelope = randomUUID();
        there.waiting.push({ id: envelope, at, data, first: letter.kind === "report" });
        return envelope;
      },
      report: (more: Record<string, unknown> = {}, files: Files = [], o = {}) =>
        me.send({ kind: "report", reply: mine.encryption, hand: mine.signing, language: "en", title: "Anyone can read other customers' receipts", where: "https://app.kelpie.example/receipts/1", how: "Change the number at the end.", bad: { by: "word", severity: "high" }, asked: [], name: "Astrid", email: "astrid@people.example", ...more }, files, o),
      write: (text: string, files: Files = []) => me.send({ kind: "message", from: "Astrid", text }, files),
      /** What came back, decrypted and checked the way the page does it. */
      async read(): Promise<Record<string, unknown>[]> {
        const out = [];
        for (const data of boxes.get(box)?.answers ?? []) {
          const { content, recipient } = await use<{ content: Uint8Array; recipient: string }>(ring, "keys.decrypt", "k", data);
          if (!(await verify(ring, it.owner, "answer", `${box} ${recipient}`, content.subarray(64), Buffer.from(content.subarray(0, 64)).toString("hex")))) throw new Error("somebody else wrote it");
          out.push(unpack(content.subarray(64)).letter);
        }
        me.seen = out.length;
        return out;
      },
    };
    return me;
  }
  return Object.assign(it, { reporter });
}
