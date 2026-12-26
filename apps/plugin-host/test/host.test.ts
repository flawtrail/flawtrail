import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import { RUN_LIMITS, Sandbox, type RunRequest } from "@flawtrail/plugin-kit/sandbox";
import { createHost } from "../src/server.ts";

const TOKEN = "t".repeat(40);
const sandbox = new Sandbox({ spare: 1, max: 2 });
let host: Server;
let port = 0;

beforeAll(async () => {
  host = createHost({ sandbox, token: TOKEN });
  await new Promise<void>((r) => host.listen(0, "127.0.0.1", r));
  port = (host.address() as AddressInfo).port;
});
afterAll(async () => {
  host.closeAllConnections();
  host.close();
  await sandbox.close();
});

const job = (body: string): RunRequest => ({
  code: `var __plugin = { default: { actions: { go: async (input, flawtrail) => { ${body} } } } };`,
  kind: "action",
  name: "go",
  input: "{}",
  context: { plugin: { id: "t", version: "1.0.0" }, settings: {}, person: null, organisation: "", origin: "https://x.example" },
  limits: { ...RUN_LIMITS.action!, wallMs: 5_000 },
});

/** Talks to the host the way the web app does. `answer` replies to calls; hanging up early is `hangUp`. */
function talk(run: RunRequest, o: { token?: string; type?: string; answer?: (method: string) => unknown; hangUp?: boolean } = {}): Promise<{ status: number; lines: Record<string, any>[] }> {
  return new Promise((resolve, reject) => {
    const req = request({ port, host: "127.0.0.1", method: "POST", path: "/run", headers: { authorization: `Bearer ${o.token ?? TOKEN}`, "content-type": o.type ?? "application/x-ndjson" } });
    const lines: Record<string, any>[] = [];
    req.on("response", (res) => {
      let rest = "";
      res.setEncoding("utf8");
      res.on("data", (d: string) => {
        const parts = (rest + d).split("\n");
        rest = parts.pop()!;
        for (const p of parts) {
          const m = JSON.parse(p) as Record<string, any>;
          lines.push(m);
          if (m.type === "call") {
            if (o.hangUp) return void req.destroy();
            req.write(`${JSON.stringify({ type: "answer", id: m.id, json: JSON.stringify({ value: o.answer?.(m.method) ?? null }) })}\n`);
          }
          if (m.type === "end") req.end();
        }
      });
      res.on("close", () => resolve({ status: res.statusCode!, lines }));
    });
    req.on("error", (e) => (o.hangUp ? resolve({ status: 0, lines }) : reject(e)));
    req.write(`${JSON.stringify({ type: "run", run })}\n`);
  });
}

it("runs a plugin and passes its calls back over the same connection", async () => {
  const r = await talk(job(`flawtrail.log.info("hi"); const a = await flawtrail.findings.get("f"); const b = await flawtrail.storage.get("k"); return [a, b];`), { answer: (m) => m });
  expect(r.status).toBe(200);
  expect(r.lines.map((l) => l.type)).toEqual(["log", "call", "call", "end"]);
  expect(JSON.parse(r.lines.at(-1)!.outcome.result)).toEqual(["findings.get", "storage.get"]);
});

it("wants the token and the right type", async () => {
  expect((await talk(job("return 1"), { token: "nope" })).status).toBe(401);
  expect((await talk(job("return 1"), { type: "text/plain" })).status).toBe(415);
  expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
});

it("stops a plugin when the web app hangs up", async () => {
  await talk(job(`await flawtrail.storage.get("k"); return 1;`), { hangUp: true });
  // Both places are free again.
  const both = await Promise.all([talk(job("return 1")), talk(job("return 2"))]);
  expect(both.map((r) => r.lines.at(-1)!.outcome.ok)).toEqual([true, true]);
});

it("keeps going after a plugin that never ends", async () => {
  const stuck = await talk({ ...job("for (;;) {}"), limits: { ...RUN_LIMITS.action!, cpuMs: 200 } });
  expect(stuck.lines.at(-1)!.outcome).toMatchObject({ ok: false, kind: "limit" });
  expect((await talk(job("return 1"))).lines.at(-1)!.outcome.ok).toBe(true);
});
