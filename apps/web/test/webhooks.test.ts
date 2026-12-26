import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { signWebhook } from "@flawtrail/db";
import { WEBHOOK_EXAMPLES } from "../app/utils/webhook-examples";

// The receiver code people copy from Settings and the guide has to work.
const SECRET = "whsec_example";
const BODY = '{"organisation":"Nordlys Æ"}';
const now = Math.floor(Date.now() / 1000);
const headers = (at: number, signature = signWebhook(SECRET, at, BODY)) => ({ "x-flawtrail-timestamp": String(at), "x-flawtrail-signature": signature });

const CASES: [string, Record<string, string>, string, boolean][] = [
  ["a genuine request", headers(now), BODY, true],
  ["a changed body", headers(now), BODY.replace("Æ", "O"), false],
  ["an old request", headers(now - 600), BODY, false],
  ["an old request with a new time", { ...headers(now - 600), "x-flawtrail-timestamp": String(now) }, BODY, false],
  ["another secret", headers(now, signWebhook("whsec_other", now, BODY)), BODY, false],
  ["no headers", {}, BODY, false],
  ["a time that isn't a number", { ...headers(now), "x-flawtrail-timestamp": "soon" }, BODY, false],
];

describe("the example receivers", () => {
  it("are the ones in the guide", () => {
    const guide = readFileSync(join(import.meta.dirname, "../../../docs/WEBHOOKS.md"), "utf8").replaceAll("\r\n", "\n");
    for (const code of Object.values(WEBHOOK_EXAMPLES)) expect(guide).toContain(code);
  });

  it("work in Node", async () => {
    const { fromFlawtrail } = (await import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(WEBHOOK_EXAMPLES.node)}`)) as { fromFlawtrail: (h: object, b: Buffer, s: string) => boolean };
    for (const [name, h, body, ok] of CASES) expect(fromFlawtrail(h, Buffer.from(body), SECRET), name).toBe(ok);
  });

  const python = ["python3", "python"].find((p) => spawnSync(p, ["-c", "print(1)"], { encoding: "utf8" }).stdout?.trim() === "1");
  it.skipIf(!python)("work in Python", () => {
    const script = `${WEBHOOK_EXAMPLES.python}\nimport json, sys\nprint(json.dumps([from_flawtrail(h, b.encode(), ${JSON.stringify(SECRET)}) for _, h, b, _ in json.loads(sys.stdin.buffer.read())]))`;
    const r = spawnSync(python!, ["-c", script], { input: JSON.stringify(CASES), encoding: "utf8" });
    expect(JSON.parse(r.stdout || "null"), r.stderr).toEqual(CASES.map((c) => c[3]));
  });
});
