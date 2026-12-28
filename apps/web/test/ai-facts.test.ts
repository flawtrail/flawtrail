import type { Db } from "@flawtrail/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { demoRoute } from "../server/utils/demo";
import { aiConfigured, assertAiMayRead, requireAi } from "../server/utils/ai-config";
import { resetThrottle, throttleKey } from "./limits";
import { standIn, type Asked } from "../../../packages/db/src/dev/stand-in";

// Who may have the facts of a finding suggested, and what is sent then. The
// provider and the database are stand-ins; the rules are the real ones.

const asked: { system: string; user: string }[] = [];
let answers: string[] = [];
vi.mock("../server/utils/ai", () => ({
  aiErrorMessage: (e: Error) => e.message,
  aiStream: async function* (_: unknown, req: { system: string; user: string }) {
    asked.push(req);
    yield answers.shift() ?? "";
  },
}));

const ANSWER = "<fact-cwe>639</fact-cwe><fact-cwe-why>The id in the path.</fact-cwe-why>";
const setUp = () => ({
  user: { id: "u1", permissions: ["ai.use"] },
  org: { aiEnabled: true, aiProvider: "openai", aiApiKey: "stored", aiBaseUrl: "", aiAzureDeployment: "", aiBlockedLabels: ["Secret"], aiSendContext: false },
  engagement: { id: "e1", label: "", aiExcluded: false },
  /** What somebody who asks for the finding gets: nothing when it isn't theirs to see. */
  access: { canEdit: true } as { canEdit: boolean } | null,
  finding: { id: "f1", title: "Refunds of others", cvssVector: "", affected: [], tags: [], description: null, impact: null, steps: null, recommendation: null, evidence: [] as object[] },
});
let world = setUp();
const recorded: { action: string; metadata: object }[] = [];
const queries: Asked[] = [];

type Sent = { type: string; data: Record<string, unknown> };
const refuse = (statusCode: number, statusMessage: string): never => {
  throw Object.assign(new Error(statusMessage), { statusCode });
};
const nitro = {
  createError: (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o),
  defineEventHandler: <T>(fn: T) => fn,
  requirePermission: async (_: unknown, p: string) => (world.user.permissions.includes(p) ? world.user : refuse(403, "Your role doesn't allow this.")),
  readValid: async (e: { body: unknown }, schema: z.ZodType) => schema.parse(e.body),
  requireFinding: async () => (world.access ? { ...world.access, finding: world.finding, engagement: { engagement: world.engagement } } : refuse(404, "That finding doesn't exist.")),
  deny: (message: string) => refuse(403, message),
  requireAi,
  assertAiMayRead,
  aiConfigured,
  throttle: (_: unknown, key: string, o: Parameters<typeof throttleKey>[1]) => throttleKey(key, o),
  collabRooms: { flush: async () => undefined },
  db: standIn({ OrgSettings: () => [world.org], Finding: ({ method }) => (method === "first" ? [world.finding] : [{ tags: ["idor", "api"] }]) }, { log: queries }),
  recordActivity: async (_: unknown, a: (typeof recorded)[number]) => void recorded.push(a),
  sendEvents: async (_: unknown, run: (send: (type: string, data: Sent["data"]) => void, signal: AbortSignal) => Promise<void>, onError: (e: unknown) => string) => {
    const sent: Sent[] = [];
    const send = (type: string, data: Sent["data"]) => void sent.push({ type, data });
    await run(send, new AbortController().signal).catch((e) => send("error", { message: onError(e) }));
    return sent;
  },
};
for (const [name, fn] of Object.entries(nitro)) vi.stubGlobal(name, fn);
const handler = (await import("../server/api/ai/facts.post")).default as unknown as (e: { body: unknown }) => Promise<Sent[]>;
const ask = () => handler({ body: { findingId: "f1" } });

beforeEach(() => {
  world = setUp();
  answers = [ANSWER];
  for (const list of [asked, recorded, queries]) list.length = 0;
});
afterEach(() => resetThrottle("ai-facts:u1"));

describe("suggesting the facts of a finding", () => {
  it("gives them to a tester, and records that AI was used without the text", async () => {
    const [done] = await ask();
    expect(done).toMatchObject({ type: "done", data: { facts: { cwe: "639", why: { cwe: "The id in the path." } } } });
    expect(recorded).toMatchObject([{ action: "used_ai", findingId: "f1", metadata: { action: "suggest_facts", attempts: 1 } }]);
    expect(JSON.stringify(recorded)).not.toContain("Refunds of others");
  });

  it.each([
    ["without the right to use AI", 403, () => (world.user.permissions = [])],
    ["for a finding they can't see", 404, () => (world.access = null)],
    ["for a finding they can only read", 403, () => (world.access = { canEdit: false })],
    ["when AI is off", 409, () => (world.org.aiEnabled = false)],
    ["when no provider is set up", 409, () => (world.org.aiApiKey = "")],
    ["for an engagement kept away from AI", 403, () => (world.engagement.aiExcluded = true)],
    ["for a classification kept away from AI", 403, () => (world.engagement.label = "Secret")],
  ])("refuses %s, and sends nothing", async (_, statusCode, change) => {
    change();
    await expect(ask()).rejects.toMatchObject({ statusCode });
    expect(asked).toEqual([]);
    expect(recorded).toEqual([]);
  });

  it("isn't there in a demo", () => expect(demoRoute("POST", "/api/ai/facts")).toBeNull());

  it("has a limit", async () => {
    for (let i = 0; i < 30; i++) {
      answers = [ANSWER];
      await ask();
    }
    await expect(ask()).rejects.toMatchObject({ statusCode: 429 });
  });

  it("leaves internal evidence and retests in the database", async () => {
    await ask();
    const [, only] = queries.find((q) => q.table === "Finding")!.before.find((b) => b.method === "include")!.args as [string, (evidence: Db["Evidence"]) => Db["Evidence"]];
    const log: Asked[] = [];
    await only(standIn({}, { log }).Evidence).all();
    expect(log[0]!.before).toContainEqual({ method: "where", args: [{ internal: false, retestId: null }] });
  });

  it("asks for the version of CVSS the finding has, or the one the calculator starts with", async () => {
    await ask();
    expect(asked[0]!.system).toContain("CVSS:4.0/");
    world.finding.cvssVector = "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:H/A:N";
    answers = [ANSWER];
    await ask();
    expect(asked[1]!.system).toContain("CVSS:3.1/");
  });

  it("sends tags of other findings only where nearby text may be sent", async () => {
    await ask();
    expect(asked[0]!.user).not.toContain("idor");
    world.org.aiSendContext = true;
    answers = [ANSWER];
    await ask();
    expect(asked[1]!.user).toContain("idor\napi");
  });

  it("asks once more after an answer it can't use, and then says so", async () => {
    answers = ["Here is what I think.", ANSWER];
    expect(await ask()).toMatchObject([{ type: "done" }]);
    answers = ["No.", "No."];
    expect(await ask()).toMatchObject([{ type: "error", data: { message: "The assistant's answer couldn't be used. Try again." } }]);
    expect(asked).toHaveLength(4);
  });
});
