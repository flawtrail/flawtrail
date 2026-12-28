import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, count, sql, there } from "@flawtrail/db";
import { testDatabase } from "../../worker/test/database";

// What an agent may add to a finding and say about it, at each step from triage
// to its owners, and who reads it. Against a real PostgreSQL in a database of
// its own; skipped without DATABASE_URL.

await testDatabase("_agent_writes_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { agentFinding, agentReadFinding, addComment, addEvidence, submitFinding } = utils as typeof import("../server/utils/agent");
const { agentCommentSchema, agentEvidenceBatchSchema, agentFindingSchema, agentLogPatchSchema, agentLogSchema } = utils as typeof import("../server/utils/agent-tools");
const { ACCOUNT, accountOf } = utils as typeof import("../server/utils/auth");
const { agentFinishEntry, agentLogActivity } = utils as typeof import("../server/utils/activity-log");
type Agent = Parameters<typeof addComment>[0];

const evidence = (caption: string, more: object = {}) => agentEvidenceBatchSchema.parse({ evidence: [{ kind: "text", caption, body: "200 OK" }], ...more });
const comment = (text: string) => agentCommentSchema.parse({ text });

describe.skipIf(!hasDb)("an agent on an engagement", () => {
  let uploads: string;
  let engagementId: string;
  let agent: Agent;
  /** The same, let in by somebody to write in their name. */
  let asPerson: Agent;

  const finding = (state: string, more: object = {}) => db.Finding.create({ engagementId, title: `One in ${state}`, severity: "high", state, createdById: "aisha", affected: ["https://shop.example/a"], ...more });
  const evidenceOf = (findingId: string) => db.Evidence.where({ findingId }).orderBy((e) => e.order.asc()).select("id", "caption", "internal", "createdById").all();
  const account = async (id: string) => accountOf(there(await db.User.where({ id }).with(ACCOUNT).first()));

  beforeAll(async () => {
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "agent-uploads-"));
  });
  beforeEach(async () => {
    await db.run(sql`TRUNCATE "User", "Role", "Engagement", "Finding" CASCADE`);
    await db.Role.create({ id: "tester", key: "tester", name: "Tester", permissions: ["findings.write", "comments.write"] });
    await db.Role.create({ id: "agent", key: "agent", name: "AI agent", permissions: ["agent.submit", "imports.run"] });
    await db.User.create({ id: "aisha", email: "aisha@fjord.example", name: "Aisha Rahman", roleId: "tester" });
    await db.User.create({ id: "recon", email: "recon@agents.invalid", name: "Recon agent", kind: "agent", roleId: "agent", ownerId: "aisha" });
    engagementId = (await db.Engagement.create({ code: "PT-26-001", title: "Shop", type: "web_app", status: "active", createdById: "aisha", members: (e) => e.create([{ userId: "aisha", role: "lead" }, { userId: "recon", role: "agent" }]) })).id;
    agent = { ...(await account("recon")), rights: ["findings", "log", "imports"] } as Agent;
    asPerson = { ...agent, actsFor: { ...(await account("aisha")), app: "Burp", everywhere: false, engagementIds: [engagementId], direct: true, endsAt: null, aiBlockedLabels: [] } } as Agent;
  });
  afterAll(async () => {
    await closeDb();
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  it("adds proof to what somebody accepted, whoever found it", async () => {
    for (const state of ["triage", "draft", "changes_requested"]) {
      const f = await finding(state);
      const { evidenceIds, ...said } = await addEvidence(agent, f.id, evidence("The order of somebody else"));
      expect(said, state).toMatchObject({ addedEvidence: 1, addedAffected: 0, audit: { action: "agent_added_evidence" } });
      expect(said).not.toHaveProperty("message");
      expect(await evidenceOf(f.id)).toEqual([{ id: evidenceIds[0], caption: "The order of somebody else", internal: false, createdById: "recon" }]);
      expect(await db.Finding.first({ id: f.id })).toMatchObject({ state, affected: f.affected, lastEditedById: null });
    }
  });

  it("adds to what a finding affects until somebody checked it, and people see that it did", async () => {
    const more = evidence("Here too", { affected: ["https://shop.example/b"] });
    for (const f of [await finding("triage"), await finding("draft", { createdById: "recon" }), await finding("draft"), await finding("changes_requested")]) {
      expect(await addEvidence(agent, f.id, more)).toMatchObject({ addedEvidence: 1, addedAffected: 1 });
      expect(await db.Finding.first({ id: f.id })).toMatchObject({ affected: ["https://shop.example/a", "https://shop.example/b"], lastEditedById: "recon" });
      expect(await db.FindingVersion.where({ findingId: f.id }).orderBy((f) => f.number.asc()).select("kind", "createdById").all()).toEqual([{ kind: "first", createdById: null }, { kind: "agent", createdById: "recon" }]);
    }
    expect(await addEvidence(asPerson, (await finding("draft")).id, more)).toMatchObject({ addedAffected: 1 });
  });

  it("leaves what somebody checked as it was: more proof is internal until a person takes it in", async () => {
    for (const state of ["in_review", "ready"]) {
      const f = await finding(state, { lastEditedById: "aisha" });
      expect(await addEvidence(agent, f.id, evidence("Still works"))).toMatchObject({ addedEvidence: 1, message: expect.stringContaining("A person decides") });
      expect(await evidenceOf(f.id)).toMatchObject([{ internal: true }]);
      expect(await db.Finding.first({ id: f.id })).toMatchObject({ state, lastEditedById: "aisha", affected: f.affected });
      await expect(addEvidence(agent, f.id, evidence("Here too", { affected: ["https://shop.example/b"] }))).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("Leave out affected") });
      expect(await evidenceOf(f.id)).toHaveLength(1);
    }
  });

  it("changes only what it submitted or what is in triage, as a plugin does for it", async () => {
    const own = { createdById: "recon" };
    for (const f of [await finding("triage"), await finding("triage", own), await finding("draft", own), await finding("changes_requested", own)]) expect(await agentFinding(agent, f.id)).toMatchObject({ id: f.id, person: null });
    for (const state of ["draft", "changes_requested", "in_review", "ready"]) await expect(agentFinding(agent, (await finding(state)).id), state).rejects.toMatchObject({ statusCode: 403, message: expect.stringContaining("only to findings you submitted") });
    for (const state of ["in_review", "ready", "dismissed"]) await expect(agentFinding(agent, (await finding(state, own)).id), state).rejects.toMatchObject({ statusCode: 409 });
    // Somebody it may write for can edit theirs.
    expect(await agentFinding(asPerson, (await finding("draft")).id)).toMatchObject({ person: { id: "aisha" } });
  });

  it("can't touch one that is released or dismissed, but can say something about it", async () => {
    const released = await finding("ready", { releasedAt: new Date(), number: 1 });
    const dismissed = await finding("dismissed");
    for (const f of [released, dismissed]) {
      await expect(addEvidence(agent, f.id, evidence("Late"))).rejects.toMatchObject({ statusCode: 409 });
      await addComment(agent, f.id, comment("I saw this again."));
    }
    expect(await evidenceOf(released.id)).toEqual([]);
  });

  it("only ever says things to the team", async () => {
    const f = await finding("ready", { releasedAt: new Date(), number: 1 });
    const { audit, ...said } = await addComment(agent, f.id, comment("The fix is only on one of the two servers."));
    expect(said).toMatchObject({ findingId: f.id, visibility: "internal" });
    expect(audit).toMatchObject({ action: "commented", metadata: { visibility: "internal" } });
    expect(await db.CommentThread.include("comments").all()).toMatchObject([{ visibility: "internal", createdById: "recon", comments: [{ authorId: "recon", body: "The fix is only on one of the two servers." }] }]);
    expect(agentCommentSchema.parse({ text: "Hi", visibility: "shared" })).toEqual({ text: "Hi" });
  });

  it("puts a note for the team beside the finding, and not in its text", async () => {
    const send = (more: object = {}) => submitFinding(agent, engagementId, agentFindingSchema.parse({ title: "Orders of others", description: "Any customer can read them.", teamNote: "TODO: try the old API", fingerprint: "idor:orders", ...more }));
    const { findingId } = await send();
    expect(await send({ teamNote: "The old API too" })).toMatchObject({ findingId, merged: true });
    const seen = await agentReadFinding(agent, findingId);
    expect(seen.description).toBe("Any customer can read them.");
    expect(seen.comments.map((c) => [c.by.name, c.visibility, c.text])).toEqual([["Recon agent", "internal", "TODO: try the old API"], ["Recon agent", "internal", "The old API too"]]);
    expect((there(await db.Finding.first({ id: findingId }))).plainText).not.toContain("TODO");
  });

  it("reads what people and other systems wrote, the oldest first", async () => {
    const f = await finding("ready", { releasedAt: new Date(), number: 1 });
    const say = (visibility: string, body: string, minute: number, from = "") => db.CommentThread.create({ engagementId, findingId: f.id, visibility, createdById: "aisha", comments: (c) => c.create({ authorId: "aisha", body, from, createdAt: new Date(Date.UTC(2026, 11, 4, 9, minute)) }) });
    await say("shared", "Fixed on Monday.", 9);
    await say("internal", "Try the old API too.", 2);
    await say("internal", "We can't reproduce it.", 5, "mira-triage, on HackerOne");
    expect((await agentReadFinding(agent, f.id)).comments.map((c) => [c.visibility, c.from, c.text])).toEqual([["internal", null, "Try the old API too."], ["internal", "mira-triage, on HackerOne", "We can't reproduce it."], ["shared", null, "Fixed on Monday."]]);
  });

  it("ends what it put in the log, and can say that it still runs after all", async () => {
    await agentLogActivity(agent, engagementId, agentLogSchema.parse({ entries: [{ startedAt: "2026-12-04T13:05:10Z", tool: "nmap" }] }));
    const { id } = there(await db.LogEntry.first());
    const after = async (change: object) => {
      await agentFinishEntry(agent, engagementId, id, agentLogPatchSchema.parse(change));
      const { endedAt, outcome } = there(await db.LogEntry.first({ id }));
      return [endedAt?.toISOString() ?? null, outcome];
    };
    expect(await after({ endedAt: "2026-12-04T13:07:00Z", outcome: "Two ports" })).toEqual(["2026-12-04T13:07:00.000Z", "Two ports"]);
    expect(await after({ outcome: "Three ports" })).toEqual(["2026-12-04T13:07:00.000Z", "Three ports"]);
    expect(await after({ endedAt: null })).toEqual([null, "Three ports"]);
  });

  it("does it as the person where they let it, by the rules for them", async () => {
    const f = await finding("ready");
    expect(await addEvidence(asPerson, f.id, evidence("From Burp", { affected: ["https://shop.example/b"] }))).toMatchObject({ addedAffected: 1, audit: { actor: { id: "aisha" }, action: "added_evidence" } });
    expect(await evidenceOf(f.id)).toMatchObject([{ internal: false, createdById: "aisha" }]);
    expect((await addComment(asPerson, f.id, comment("Checked with Burp."))).audit).toMatchObject({ actor: { id: "aisha" } });
    expect(await db.Comment.first()).toMatchObject({ authorId: "aisha" });
    there(await db.Role.where({ id: "tester" }).updateFirst({ permissions: ["findings.write"] }));
    const quiet = { ...asPerson, actsFor: { ...asPerson.actsFor!, ...(await account("aisha")) } } as Agent;
    await expect(addComment(quiet, f.id, comment("Again"))).rejects.toMatchObject({ statusCode: 403 });
  });

  it("does none of it elsewhere, with a token that only reads, or once the engagement is closed", async () => {
    const f = await finding("draft");
    await expect(addComment({ ...agent, rights: [] } as Agent, f.id, comment("Hi"))).rejects.toMatchObject({ statusCode: 403 });
    there(await db.Engagement.where({ id: engagementId }).updateFirst({ status: "closed" }));
    await expect(addComment(agent, f.id, comment("Hi"))).rejects.toMatchObject({ statusCode: 409 });
    await expect(addEvidence(agent, f.id, evidence("Late"))).rejects.toMatchObject({ statusCode: 409 });
    await db.EngagementMember.where({ userId: "recon" }).deleteAndCount();
    for (const no of [() => addComment(agent, f.id, comment("Hi")), () => addEvidence(agent, f.id, evidence("x")), () => agentReadFinding(agent, f.id)]) await expect(no()).rejects.toMatchObject({ statusCode: 404 });
    expect(await count(db.Comment)).toBe(0);
  });
});
