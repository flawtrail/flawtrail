import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Encrypter } from "age-encryption";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BYTES_CALLS, MAX_BYTES, RunBytes } from "../src/bytes.ts";
import { KEYS_CALLS, makeKeys, MAX_IDENTITIES, publicKeys, readKeyFile, replaceKeys, writeKeyFile, type KeyRing } from "../src/keys.ts";
import { manifestSchema } from "../src/manifest.ts";
import { defaultSettings, missingSettings, readSecret, readSettings } from "../src/settings.ts";
import { closeSandboxes, testPlugin, type TestOptions } from "../src/testing.ts";

// Keys that Flawtrail keeps for a plugin, and bytes that a plugin works with
// without holding them.

const folder = mkdtempSync(join(import.meta.dirname, "tmp-keys-"));
const manifest = { id: "letters", name: "Letters", version: "1.0.0", api: 1, description: "Reads letters.", publisher: "Someone", license: "MIT", permissions: ["write:inbox"], hosts: ["letters.example"], settings: [{ key: "keys", label: "Keys", type: "keys" }, { key: "address", label: "Address", type: "text" }], calls: ["ask"] };
beforeAll(() => {
  mkdirSync(join(folder, "src"));
  writeFileSync(join(folder, "plugin.json"), JSON.stringify(manifest));
  // Each call is a small script, so a test says what it does where it checks it.
  writeFileSync(join(folder, "src/server.ts"), `import { definePlugin } from "@flawtrail/plugin-kit";
const scripts = {
  async roundTrip(f, [text]) {
    const { encryption } = await f.keys.public("keys");
    const sealed = await f.keys.encrypt(encryption, text);
    const { content, recipient } = await f.keys.decrypt("keys", sealed);
    return { larger: sealed.size > text.length, same: await f.bytes.read(content) === text, mine: recipient === encryption, fields: Object.keys(sealed), frozen: Object.isFrozen(sealed) };
  },
  async sign(f, [text]) {
    const { signing } = await f.keys.public("keys");
    const signature = await f.keys.sign("keys", text);
    return { signing, signature, good: await f.keys.verify(signing, await f.bytes.from(text), signature), other: await f.keys.verify(signing, text + "!", signature), nonsense: await f.keys.verify("flawtrail1x", text, "zz") };
  },
  async parts(f) {
    const all = await f.bytes.join(["ab", await f.bytes.from("0a0b", "hex"), await f.bytes.from("AAH/", "base64"), "æ"]);
    const some = await f.bytes.slice(all, 2, 5);
    return { size: all.size, hex: await f.bytes.read(all, "hex"), some: await f.bytes.read(some, "hex"), last: await f.bytes.read(all, "text", 7), same: f.sha256("ab") === (await f.bytes.from("ab")).sha256, base64: await f.bytes.read(some, "base64") };
  },
  async gone(f) {
    const b = await f.bytes.from("ab");
    await f.bytes.drop(b);
    return f.bytes.read(b);
  },
  async send(f, [as]) {
    const r = await f.fetch("https://letters.example/a", { method: "POST", body: await f.bytes.from("00ff", "hex"), as });
    return { ok: r.ok, text: r.text, bytes: r.bytes && await f.bytes.read(r.bytes, "hex") };
  },
  async forged(f) {
    const r = await f.fetch("https://letters.example/a", { method: "POST", body: { bytes: "b1", size: 1 } });
    return r.status;
  },
  wrongKeys: (f) => f.keys.sign("address", "a"),
  decrypt: async (f) => f.keys.decrypt("keys", await f.bytes.from("not encrypted")),
  hex: (f) => f.bytes.from("abc", "hex"),
  base64: (f) => f.bytes.from("a*b=", "base64"),
  settings: (f) => f.settings,
  uuid: (f) => [f.uuid(), f.uuid()],
  async report(f) {
    const file = await f.bytes.from("PK", "text");
    const added = await f.inbox.add([{ rule: "1", title: "A report", severity: "high", evidence: [{ caption: "The page", file, name: "page.zip" }, { text: "Hello" }] }]);
    const later = await f.inbox.attach({ rule: "1" }, [{ file, name: "more.txt" }]);
    const none = await f.inbox.attach({ rule: "2" }, [{ text: "x" }]).catch((e) => e.code);
    const unnamed = await f.inbox.attach({ rule: "1" }, [{ file }]).catch((e) => e.code);
    return { added, later, none, unnamed };
  },
};
export default definePlugin({ calls: { async ask({ input: [name, ...args] }, flawtrail) {
  try { return (await scripts[name](flawtrail, args)) ?? null; } catch (e) { return { code: e.code, message: e.message }; }
} } });`);
});
afterAll(async () => {
  rmSync(folder, { recursive: true, force: true });
  await closeSandboxes();
});
async function letters(options: TestOptions = {}) {
  const p = await testPlugin(folder, options);
  return { ...p, ask: (name: string, ...args: unknown[]) => p.call("ask", [name, ...args]) as Promise<Record<string, unknown>> };
}

describe("keys", () => {
  it("encrypt and decrypt, and the plugin gets only what to call the bytes by", async () => {
    const p = await letters();
    expect(await p.ask("roundTrip", "Blåbær 🫐")).toEqual({ larger: true, same: true, mine: true, fields: ["bytes", "size", "sha256"], frozen: true });
    expect(await p.ask("decrypt")).toMatchObject({ code: "invalid", message: expect.stringContaining("can't decrypt") });
  });

  it("sign, and others can check it", async () => {
    const p = await letters();
    const r = await p.ask("sign", "Hello");
    expect(r).toMatchObject({ signing: expect.stringMatching(/^flawtrail1[02-9ac-hj-np-z]{58}$/), signature: expect.stringMatching(/^[0-9a-f]{128}$/), good: true, other: false, nonsense: false });
  });

  it("aren't a setting that the plugin or anybody else reads", async () => {
    const p = await letters({ settings: { address: "here" } });
    expect(await p.ask("settings")).toEqual({ address: "here" });
    expect(await p.ask("wrongKeys")).toMatchObject({ code: "invalid" });
    const m = manifestSchema.parse(manifest);
    expect([defaultSettings(m), missingSettings(m, {}, [])]).toEqual([{ address: "" }, []]);
    expect(readSettings(m, { keys: "AGE-SECRET-KEY-PQ-1A" })).toEqual({ address: "" });
    expect(() => readSecret(m, {}, "keys", "AGE-SECRET-KEY-PQ-1A")).toThrow();
  });

  it("are written to a file and read from it, with the older ones", async () => {
    const first = await makeKeys();
    const second = await replaceKeys(first);
    const [before, after] = await Promise.all([publicKeys(first), publicKeys(second)]);
    expect(after.signing).toBe(before.signing);
    expect(after.encryption).not.toBe(before.encryption);
    const file = writeKeyFile("Letterbox", second);
    expect(await readKeyFile(file)).toEqual(second);
    // The command line tool of the page writes no list of older ones, and other words around them.
    const { identity, made } = first.identities[0]!;
    expect(await readKeyFile(JSON.stringify({ address: "https://security.example", name: "Example", identity, secret: first.secret, made }))).toEqual(first);
    for (const wrong of ["", "[]", "{}", file.replace(/AGE-SECRET-KEY-PQ-1..../, "AGE-SECRET-KEY-PQ-1QQQQ"), JSON.stringify({ identity, secret: "flawtrail1qq" })]) await expect(readKeyFile(wrong)).rejects.toMatchObject({ code: "invalid" });

    // What came before the key was replaced can still be read.
    const old = await letters({ keys: { keys: first } });
    expect(await old.ask("roundTrip", "a")).toMatchObject({ same: true });
    expect(old.keys.get("keys")).toEqual(first);
  });
});

describe("something that a stranger encrypted", () => {
  const open = async (ring: KeyRing, data: Uint8Array) => {
    const bytes = new RunBytes();
    const { content, recipient } = (await KEYS_CALLS["keys.decrypt"].work({ bytes, keys: () => ring }, ["keys", await bytes.hold(data)])) as { content: { bytes: string }; recipient: string };
    return { text: Buffer.from(bytes.get(content)), recipient };
  };
  const encrypted = (recipients: string[], data: Uint8Array) => {
    const e = new Encrypter();
    for (const r of recipients) e.addRecipient(r);
    return e.encrypt(data);
  };

  it("is read with an older key too, and not when anything in it was changed", async () => {
    const before = await makeKeys();
    const { encryption } = await publicKeys(before);
    // More than one piece.
    const data = Buffer.alloc(2_500_000, "Blåbær ");
    const sealed = await encrypted([encryption], data);
    const { text, recipient } = await open(await replaceKeys(before), sealed);
    expect([text.equals(data), recipient]).toEqual([true, encryption]);
    for (const at of [40, sealed.length - 1, 1_500_000]) await expect(open(before, Uint8Array.from(sealed, (b, i) => (i === at ? b ^ 1 : b))), String(at)).rejects.toMatchObject({ code: "invalid" });
    await expect(open(before, sealed.subarray(0, 1_000_000))).rejects.toMatchObject({ code: "invalid" });
  });

  it("isn't tried when it is for very many", async () => {
    const [mine, other] = await Promise.all([makeKeys(), makeKeys()]);
    const [me, them] = await Promise.all([publicKeys(mine), publicKeys(other)]);
    const few = [...Array(7).fill(them.encryption), me.encryption];
    expect((await open(mine, await encrypted(few, Buffer.from("a")))).text.toString()).toBe("a");
    await expect(open(mine, await encrypted([...few, me.encryption], Buffer.from("a")))).rejects.toMatchObject({ code: "invalid" });
  });

  it("can still be read after many new keys, because none is pushed out", async () => {
    const ring = await makeKeys();
    const full = { ...ring, identities: Array(MAX_IDENTITIES).fill(ring.identities[0]) as KeyRing["identities"] };
    await expect(replaceKeys(full)).rejects.toMatchObject({ code: "limit" });
    expect((await readKeyFile(writeKeyFile("Letterbox", full))).identities).toHaveLength(MAX_IDENTITIES);
  });
});

describe("bytes", () => {
  it("are put together, cut and read", async () => {
    const p = await letters();
    expect(await p.ask("parts")).toEqual({ size: 9, hex: "61620a0b0001ffc3a6", some: "0a0b00", last: "æ", same: true, base64: "CgsA" });
    expect(await p.ask("gone")).toMatchObject({ code: "not_found" });
    for (const name of ["hex", "base64"]) expect(await p.ask(name), name).toMatchObject({ code: "invalid" });
    const [a, b] = (await p.ask("uuid")) as unknown as string[];
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/);
    expect(a).not.toBe(b);
  });

  it("are sent and fetched, and nothing that only looks like them", async () => {
    const seen: unknown[] = [];
    const p = await letters({ fetch: (r) => (seen.push(r.bytes ? Buffer.from(r.bytes).toString("hex") : r.body), { body: new Uint8Array([1, 2, 254]) }) });
    expect(await p.ask("send", "bytes")).toEqual({ ok: true, text: "", bytes: "0102fe" });
    expect(await p.ask("send", "text")).toMatchObject({ ok: true, bytes: null });
    expect(await p.ask("forged")).toBe(200);
    expect(seen).toEqual(["00ff", "00ff", '{"bytes":"b1","size":1}']);
  });

  it("have room for so much, counted once for parts of the same", async () => {
    const all = new RunBytes();
    const half = await all.hold(new Uint8Array(MAX_BYTES / 2));
    const part = await all.hold(all.get(half).subarray(10, 20));
    await all.hold(new Uint8Array(MAX_BYTES / 2));
    await expect(all.hold(new Uint8Array(1))).rejects.toThrow(/256 MB/);
    all.drop(half);
    all.drop(half);
    await expect(all.hold(new Uint8Array(1))).rejects.toThrow(/256 MB/);
    all.drop(part);
    expect((await all.hold(new Uint8Array(1))).size).toBe(1);
  });

  it("aren't put together when there is no room for the result, and end somewhere", async () => {
    const all = new RunBytes();
    const part = await all.hold(new Uint8Array(MAX_BYTES / 4));
    const concat = vi.spyOn(Buffer, "concat");
    expect(() => BYTES_CALLS["bytes.join"].work(all, [Array(1_000).fill(part)] as never)).toThrow(/256 MB/);
    expect(concat).not.toHaveBeenCalled();
    concat.mockRestore();
    const again = async () => {
      for (;;) all.drop(await all.hold(all.get(part)));
    };
    await expect(again()).rejects.toThrow(/8 GB/);
  }, 60_000);

  it("go along with a report as files", async () => {
    const p = await letters();
    expect(await p.ask("report")).toEqual({ added: { added: 1, known: 0, refused: [] }, later: { to: "report", refused: [] }, none: "not_found", unnamed: "invalid" });
    expect(p.seen.files.map((f) => [f.name, f.caption, Buffer.from(f.data).toString()])).toEqual([["page.zip", "The page", "PK"], ["more.txt", "", "PK"]]);
    expect(p.seen.attached).toHaveLength(1);
  });
});
