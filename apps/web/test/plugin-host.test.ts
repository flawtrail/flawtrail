import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { RUN_LIMITS, Sandbox, type RunRequest } from "@flawtrail/plugin-kit/sandbox";
import { createHost } from "../../plugin-host/src/server";
import { runOnHost } from "../server/utils/plugins/host";

// The web app's end of the connection, with the real plugin host, and with one
// that goes away in the middle.

const sandbox = new Sandbox({ spare: 1, max: 2 });
afterAll(() => sandbox.close());

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  vi.unstubAllEnvs();
});
async function listen(s: Server) {
  server = s;
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  vi.stubEnv("PLUGIN_HOST_URL", `http://127.0.0.1:${(s.address() as AddressInfo).port}`);
}

const run = (body: string, input: unknown = {}): RunRequest => ({
  code: `var __plugin = { default: { actions: { go: async (input, flawtrail) => { ${body} } } } };`,
  kind: "action",
  name: "go",
  input: JSON.stringify(input),
  context: { plugin: { id: "t", version: "1.0.0" }, settings: {}, person: null, organisation: "", origin: "https://x.example" },
  limits: { ...RUN_LIMITS.action!, wallMs: 5_000 },
});
const nothing = { answer: async () => '{"value":null}', log: () => undefined };

describe("a run on the plugin host", () => {
  it("survives characters that some readers take for the end of a line", async () => {
    await listen(createHost({ sandbox, token: "" }));
    const odd = "a\u2028b\u2029c\r\nd";
    const asked: string[] = [];
    const logged: string[] = [];
    const r = await runOnHost(run("flawtrail.log.info(input.odd); const f = await flawtrail.findings.get(input.odd); return [input.odd, f.title];", { odd }), {
      answer: async (_, args) => (asked.push(...(JSON.parse(args) as string[])), JSON.stringify({ value: { title: odd } })),
      log: (_, message) => logged.push(message),
    });
    expect(r).toMatchObject({ ok: true });
    expect(JSON.parse((r as { result: string }).result)).toEqual([odd, odd]);
    expect([asked, logged]).toEqual([[odd], [odd]]);
  });

  it("answers a few calls at a time, and all of them", async () => {
    await listen(createHost({ sandbox, token: "" }));
    let [now, most, all] = [0, 0, 0];
    const r = await runOnHost(run("await Promise.all(Array.from({ length: 40 }, (_, i) => flawtrail.findings.get(String(i)))); return 1;"), {
      ...nothing,
      answer: async () => {
        most = Math.max(most, ++now);
        all++;
        await new Promise((r) => setTimeout(r, 2));
        now--;
        return '{"value":null}';
      },
    });
    expect([r.ok, most, all]).toEqual([true, 5, 40]);
  });

  it.each([
    ["ends", (write: (s: string) => void, end: () => void) => (write('{"type":"log","level":"info","message":"x"}\n'), end())],
    ["ends in the middle of a line", (write: (s: string) => void, end: () => void) => (write('{"type":"en'), end())],
    ["breaks off", (write: (s: string) => void, _: () => void, destroy: () => void) => (write("{"), setTimeout(destroy, 20))],
  ])("is over when the host %s", async (_, act) => {
    await listen(
      createServer((_req, res) => {
        res.writeHead(200).flushHeaders();
        act((s) => res.write(s), () => res.end(), () => res.destroy());
      }),
    );
    expect(await runOnHost(run(""), nothing)).toMatchObject({ ok: false, kind: "host", message: expect.stringContaining("stopped before") });
  });

  it("is over when Flawtrail itself can't answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await listen(createHost({ sandbox, token: "" }));
    const r = await runOnHost(run('await flawtrail.findings.get("1");'), { ...nothing, answer: async () => Promise.reject(new Error("no")) });
    expect(r).toMatchObject({ ok: false, kind: "host" });
    vi.restoreAllMocks();
  });
});
