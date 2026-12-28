import { afterAll, describe, expect, it } from "vitest";
import { RUN_LIMITS, Sandbox, type RunLimits, type RunOutcome } from "../src/sandbox/index.ts";

// The sandbox against plugins that don't play fair. Each piece of code here is
// what a hostile or broken plugin could contain, run the way Flawtrail runs it.

const sandbox = new Sandbox({ spare: 2, max: 4 });
afterAll(() => sandbox.close());

const limits: RunLimits = { ...RUN_LIMITS.action!, cpuMs: 500, wallMs: 5_000, memoryMb: 32, calls: 20, resultChars: 10_000 };
const context = { plugin: { id: "test", version: "1.0.0" }, settings: { site: "https://x.example" }, person: null, organisation: "Nordlys", origin: "https://flawtrail.example" };

interface Run {
  outcome: RunOutcome;
  calls: { method: string; args: unknown[] }[];
  logs: string[];
}
/** Runs `body` as the action "go". `flawtrail` and `input` are there, as in a real plugin. */
async function go(body: string, o: { answers?: Record<string, unknown>; input?: unknown; limits?: Partial<RunLimits>; code?: string } = {}): Promise<Run> {
  const calls: Run["calls"] = [];
  const logs: string[] = [];
  const code = o.code ?? `var __plugin = { default: { actions: { go: async (input, flawtrail) => { ${body} } } } };`;
  const outcome = await sandbox.run(
    { code, kind: "action", name: "go", input: JSON.stringify(o.input ?? {}), context, limits: { ...limits, ...o.limits } },
    {
      answer: async (method, args) => {
        calls.push({ method, args: JSON.parse(args) });
        const a = o.answers?.[method];
        return JSON.stringify(a instanceof Error ? { error: { message: a.message, code: "forbidden" } } : { value: a ?? null });
      },
      log: (level, message) => logs.push(`${level}: ${message}`),
    },
  );
  return { outcome, calls, logs };
}
const value = (r: Run) => (r.outcome.ok ? JSON.parse(r.outcome.result) : r.outcome);

describe("a plugin run", () => {
  it("gets its input, settings and answers from Flawtrail", async () => {
    const r = await go(`const f = await flawtrail.findings.get(input.id); flawtrail.log.info("got", f); return { title: f.title, site: flawtrail.settings.site, link: flawtrail.url("/findings/1") };`, {
      input: { id: "f1" },
      answers: { "findings.get": { title: "SQL injection" } },
    });
    expect(value(r)).toEqual({ title: "SQL injection", site: "https://x.example", link: "https://flawtrail.example/findings/1" });
    expect(r.calls).toEqual([{ method: "findings.get", args: ["f1"] }]);
    expect(r.logs).toEqual(['info: got {"title":"SQL injection"}']);
  });

  it("can't ask for more at once than the host can hold", async () => {
    const big = { limits: { memoryMb: 200, cpuMs: 3000 } };
    const all = await go(`const s = "x".repeat(4_000_000); await Promise.all(Array.from({ length: 10 }, () => flawtrail.findings.get(s)));`, big);
    expect(value(all)).toMatchObject({ kind: "limit", message: expect.stringContaining("too much at once") });
    const inTurn = await go(`const s = "x".repeat(4_000_000); for (let i = 0; i < 10; i++) await flawtrail.findings.get(s); return 1;`, big);
    expect(value(inTurn)).toBe(1);
    expect(value(await go(`__call("findings.get", { length: 1, toString: () => "[]" });`))).toMatchObject({ kind: "handler" });
  });

  it("scores CVSS the way Flawtrail does, and says so when a vector isn't whole", async () => {
    const r = await go(`return ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", "cvss:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N/E:P", "CVSS:3.1/AV:N", "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:X", "high", null].map((v) => flawtrail.cvss(v));`);
    expect(value(r)).toEqual([
      { vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", score: 9.8, severity: "critical" },
      { vector: "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N", score: 9.3, severity: "critical" },
      null,
      null,
      null,
      null,
    ]);
  });

  it("sees a refusal as an error it can catch", async () => {
    const r = await go(`try { await flawtrail.findings.list(); } catch (e) { return [e.name, e.code, e.message]; }`, { answers: { "findings.list": new Error("Not allowed.") } });
    expect(value(r)).toEqual(["FlawtrailError", "forbidden", "Not allowed."]);
  });

  it("can do several things at once", async () => {
    const r = await go(`const all = await Promise.all([1, 2, 3].map((n) => flawtrail.storage.get("k" + n))); return all.length;`);
    expect(value(r)).toBe(3);
  });

  it("reads XML with lists for elements, decoded once", async () => {
    const xml = `<?xml version="1.0"?><run a="1 &amp; 2"><host n="x">A &lt;b&gt; &amp;amp;</host></run>`;
    const r = await go(`return flawtrail.xml(input.xml);`, { input: { xml } });
    expect(value(r)).toEqual({ run: [{ "@a": "1 & 2", host: [{ "@n": "x", "#text": "A <b> &amp;" }] }] });
  });

  it("has the few web functions plugins expect", async () => {
    expect(value(await go(`return [URL.parse("no address"), URL.parse("https://h.example/a")?.pathname];`))).toEqual([null, "/a"]);
    const r = await go(`const u = new URL("/a?b=1", "https://h.example"); u.searchParams.set("q", "x y&z"); return [u.href, u.host, atob(btoa("hei")), flawtrail.sha256("a").slice(0, 8)];`);
    expect(value(r)).toEqual(["https://h.example/a?b=1&q=x%20y%26z", "h.example", "hei", "ca978112"]);
  });
});

describe("a hostile plugin", () => {
  it("finds no Node, files, network or environment", async () => {
    const r = await go(`return ["process", "require", "fetch", "WebSocket", "XMLHttpRequest", "Worker", "WebAssembly", "Deno", "Bun", "module", "Buffer", "setTimeout", "__call", "__sync", "__log", "__context"].filter((n) => typeof globalThis[n] !== "undefined");`);
    expect(value(r)).toEqual([]);
  });

  it("can't climb out through constructors", async () => {
    const r = await go(`
      const tries = [
        () => flawtrail.findings.get.constructor("return typeof process")(),
        () => (async () => {}).constructor("return typeof process")(),
        () => globalThis.constructor.constructor("return typeof process")(),
        () => { try { null.x } catch (e) { return e.constructor.constructor("return typeof process")() } },
      ];
      return Promise.all(tries.map(async (t) => { try { return await t() } catch (e) { return "threw" } }));`);
    for (const v of value(r) as string[]) expect(["undefined", "threw"]).toContain(v);
  });

  it("can't import anything", async () => {
    const r = await go(`return await import("node:fs");`);
    expect(r.outcome.ok).toBe(false);
  });

  it.each([
    ["in the handler", { body: "for (;;) {}" }],
    ["after an answer", { body: "await flawtrail.storage.get('x'); for (;;) {}" }],
    ["while it loads", { body: "", code: "for (;;) {}" }],
    ["in a regular expression", { body: `return /^(a+)+$/.test("a".repeat(40) + "!");` }],
    ["and catches everything", { body: "for (;;) { try { for (;;) {} } catch {} }" }],
  ])("is stopped when it loops forever %s", async (_what, { body, code }: { body: string; code?: string }) => {
    const started = Date.now();
    const r = await go(body, { code });
    expect(r.outcome).toMatchObject({ ok: false, kind: "limit" });
    expect(Date.now() - started).toBeLessThan(4_500);
  });

  it("is stopped when it fills memory", async () => {
    const r = await go(`const a = []; for (;;) a.push(new Array(10000).fill("x" + a.length));`, { limits: { cpuMs: 4_000 } });
    expect(r.outcome).toMatchObject({ ok: false, kind: "limit" });
  });

  it("is stopped when it recurses without end", async () => {
    const r = await go(`const f = () => f() + 1; return f();`);
    expect(r.outcome.ok).toBe(false);
  });

  it("is stopped when it floods Flawtrail with calls", async () => {
    const r = await go(`for (let i = 0; i < 1000; i++) await flawtrail.storage.get("k");`);
    expect(r.outcome).toMatchObject({ ok: false, kind: "limit" });
    expect(r.calls.length).toBeLessThanOrEqual(20);
  });

  it("is stopped when it waits for nothing", async () => {
    const r = await go(`await new Promise(() => {});`);
    expect(r.outcome).toMatchObject({ ok: false, kind: "handler" });
  });

  it("is stopped when Flawtrail's answer never comes", async () => {
    const outcome = await sandbox.run(
      { code: `var __plugin = { default: { actions: { go: (i, s) => s.storage.get("x") } } };`, kind: "action", name: "go", input: "{}", context, limits: { ...limits, wallMs: 300 } },
      { answer: () => new Promise(() => {}), log: () => undefined },
    );
    expect(outcome).toMatchObject({ ok: false, kind: "limit" });
  });

  it("can't hand back more than allowed, or log without end", async () => {
    expect((await go(`return "x".repeat(20000);`)).outcome).toMatchObject({ ok: false, kind: "limit" });
    const r = await go(`for (let i = 0; i < 5000; i++) flawtrail.log.info("y".repeat(5000)); return 1;`);
    expect(r.logs.length).toBeLessThanOrEqual(202);
    expect(Math.max(...r.logs.map((l) => l.length))).toBeLessThan(2_100);
  });

  it("can't use XML entities to grow or read files", async () => {
    const bomb = `<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;">]><x>&b;</x>`;
    const r = await go(`try { return flawtrail.xml(input.xml) } catch (e) { return e.message }`, { input: { xml: bomb } });
    expect(value(r)).toMatch(/entities/);
  });

  it("leaves nothing for the next run", async () => {
    await go(`globalThis.leak = "secret"; Object.prototype.leak = "secret"; Array.prototype.map = () => "broken"; return 1;`);
    const r = await go(`return [typeof globalThis.leak, typeof ({}).leak, [1].map((x) => x + 1)];`);
    expect(value(r)).toEqual(["undefined", "undefined", [2]]);
  });

  it("doesn't hold up other plugins", async () => {
    const slow = go(`for (;;) {}`, { limits: { cpuMs: 2_000 } });
    const started = Date.now();
    expect(value(await go(`return 1;`))).toBe(1);
    expect(Date.now() - started).toBeLessThan(1_500);
    expect((await slow).outcome.ok).toBe(false);
  });

  it("can only call handlers the plugin itself defines", async () => {
    const r = await sandbox.run({ code: `var __plugin = { default: { actions: {} } };`, kind: "action", name: "toString", input: "{}", context, limits }, { answer: async () => "{}", log: () => undefined });
    expect(r).toMatchObject({ ok: false, kind: "missing" });
  });
});
