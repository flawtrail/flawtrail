import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, count, each, sql, storeAsset, there } from "@flawtrail/db";
import { testDatabase } from "../../worker/test/database";

// Evidence that agents read, correct and remove, what changed since they last
// looked, leads, and imports that brought nothing. Against a real PostgreSQL in
// a database of its own; skipped without DATABASE_URL.

await testDatabase("_agent_proof_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { agentReadFinding, addComment, addEvidence } = utils as typeof import("../server/utils/agent");
const { agentChangesQuery, agentCommentSchema, agentEvidenceBatchSchema, agentEvidencePatchSchema, agentEvidenceQuery, mcpEvidence } = utils as typeof import("../server/utils/agent-tools");
const { readEvidence, removeOwnEvidence, updateEvidence } = utils as typeof import("../server/utils/agent-evidence");
const { agentListChanges } = utils as typeof import("../server/utils/agent-changes");
const { agentAddLead, agentChangeLead, agentListLeads, openLeads } = utils as typeof import("../server/utils/leads");
const { broughtNothing, runImport } = utils as typeof import("../server/utils/imports");
const { ACCOUNT, accountOf } = utils as typeof import("../server/utils/auth");
const { mayReadEvidence } = utils as typeof import("../server/utils/evidence");
const { recordFetch } = utils as typeof import("../server/utils/agent-fetches");
type Agent = Parameters<typeof addComment>[0];

/** The start of a PNG of 1 × 1. */
const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex");
const PAGE = '<form action="https://shop.example/pay"></form><script>document.forms[0].submit()</script>';
const read = (more: object = {}) => agentEvidenceQuery.parse(more);
const patch = (b: object) => agentEvidencePatchSchema.parse(b);

describe.skipIf(!hasDb)("what an agent", () => {
  let uploads: string;
  let engagementId: string;
  let elsewhere: string;
  let agent: Agent;
  let other: Agent;
  /** The same, let in by somebody to write in their name. */
  let asPerson: Agent;

  const account = async (id: string) => accountOf(there(await db.User.where({ id }).with(ACCOUNT).first()));
  const finding = (state: string, more: object = {}) => db.Finding.create({ engagementId, title: `One in ${state}`, severity: "high", state, createdById: "aisha", ...more });
  const evidence = (findingId: string, more: object = {}) => db.Evidence.create({ findingId, kind: "text", caption: "Output", body: "200 OK", createdById: "recon", ...more });
  const file = (name: string, data: string | Buffer, userId = "recon") => storeAsset(Buffer.from(data as string), { kind: "evidence", originalName: name, userId });
  const act = (action: string, more: object = {}, at = Date.now() - 60_000) => db.ActivityEvent.create({ action, actorId: "aisha", entityType: "engagement", engagementId, createdAt: new Date(at), ...more });

  beforeAll(async () => {
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "agent-proof-"));
    process.env.SECRETS_KEY ??= "a-key-for-tests-only-of-more-than-32-characters";
  });
  beforeEach(async () => {
    await db.run(sql`TRUNCATE "User", "Role", "Engagement", "Finding", "Asset", "Plugin", "ActivityEvent" CASCADE`);
    await db.Role.create({ id: "tester", key: "tester", name: "Tester", permissions: ["findings.write", "comments.write"] });
    await db.Role.create({ id: "agent", key: "agent", name: "AI agent", permissions: ["agent.submit", "imports.run"] });
    await db.User.create({ id: "aisha", email: "aisha@fjord.example", name: "Aisha Rahman", roleId: "tester" });
    for (const [id, name] of [["recon", "Recon agent"], ["night", "Night agent"]] as const) await db.User.create({ id, email: `${id}@agents.invalid`, name, kind: "agent", roleId: "agent", ownerId: "aisha" });
    const members = ["aisha", "recon", "night"].map((userId) => ({ userId, role: userId === "aisha" ? "lead" : "agent" }));
    engagementId = (await db.Engagement.create({ code: "PT-26-001", title: "Shop", type: "web_app", status: "active", createdById: "aisha", members: each(members) })).id;
    elsewhere = (await db.Engagement.create({ code: "PT-26-002", title: "Bank", type: "web_app", status: "active", createdById: "aisha", members: each(members.slice(0, 1)) })).id;
    agent = { ...(await account("recon")), rights: ["findings", "log", "imports"] } as Agent;
    other = { ...(await account("night")), rights: ["findings", "log", "imports"] } as Agent;
    asPerson = { ...agent, tokenId: "burp", actsFor: { ...(await account("aisha")), app: "Burp", everywhere: false, engagementIds: [engagementId], direct: true, endsAt: null, aiBlockedLabels: [] } } as Agent;
  });
  afterAll(async () => {
    await closeDb();
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  describe("reads of evidence", () => {
    it("is the whole text, a part at a time", async () => {
      const f = await finding("ready");
      const long = "0123456789".repeat(1200);
      const e = await evidence(f.id, { kind: "http", request: "GET / HTTP/1.1", response: long, body: "", createdById: "aisha", internal: true });
      const first = await readEvidence(agent, e.id, read({ limit: 7000 }));
      expect(first).toMatchObject({ findingId: f.id, kind: "http", internal: true, request: "GET / HTTP/1.1", next: 7000, canUpdate: false, file: null });
      const second = await readEvidence(agent, e.id, read({ from: first.next, limit: 7000 }));
      expect(second).toMatchObject({ request: "", next: null });
      expect((first as unknown as { response: string }).response + (second as unknown as { response: string }).response).toBe(long);
    });

    it("is the text of a file, and a picture as a picture", async () => {
      const f = await finding("triage");
      const page = await evidence(f.id, { kind: "file", body: "", assetId: (await file("csrf.html", PAGE)).id });
      expect(await readEvidence(agent, page.id, read())).toMatchObject({ file: { name: "csrf.html", size: PAGE.length, shape: "text" }, fileText: PAGE, next: null });
      const shot = await evidence(f.id, { kind: "image", body: "", assetId: (await file("a.png", PNG)).id });
      const seen = await readEvidence(agent, shot.id, read());
      expect(seen).toMatchObject({ picture: { mimeType: "image/png", data: PNG.toString("base64") } });
      // Over MCP it comes as a picture, not as letters in the text.
      const { content } = mcpEvidence(seen);
      expect(content.map((c) => c.type)).toEqual(["text", "image"]);
      expect(JSON.stringify(content[0])).not.toContain(PNG.toString("base64"));
      for (const [name, data] of [["a.pdf", "%PDF-1.7"], ["a.pcap", Buffer.from("d4c3b2a1", "hex")]] as const) {
        const e = await evidence(f.id, { kind: "file", body: "", assetId: (await file(name, data)).id });
        expect(await readEvidence(agent, e.id, read())).toMatchObject({ file: { name }, message: expect.stringContaining("can't be read here") });
      }
    });

    it("is in the audit log: which key, from where and what, and an hour later again", async () => {
      const f = await finding("ready", { number: 7 });
      const [e, shot] = [await evidence(f.id), await evidence(f.id, { kind: "image", caption: "", body: "", assetId: (await file("a.png", PNG)).id })];
      let from: string | null = "10.0.0.8";
      vi.stubGlobal("keptIp", () => from);
      vi.stubGlobal("getHeader", () => "curl/8.9");
      const fetched = async (id: string, as = { ...agent, tokenId: "script" } as Agent) => recordFetch({ method: "GET" } as never, as, (await readEvidence(as, id, read({ limit: 1000 }))).audit);
      const log = () => db.ActivityEvent.where({ action: "fetched_evidence" }).orderBy((a) => a.createdAt.asc()).all();
      await fetched(e.id);
      // The next part of a long text isn't another line.
      await fetched(e.id);
      expect(await log()).toEqual([expect.objectContaining({ actorId: "recon", tokenId: "script", ip: "10.0.0.8", entityType: "finding", entityId: f.id, findingId: f.id, engagementId, metadata: expect.objectContaining({ number: 7, title: "One in ready", evidence: e.id, what: "Output" }) })]);
      expect(JSON.stringify(await log())).not.toContain("200 OK");
      await fetched(shot.id);
      expect((await log())[1]!.metadata).toMatchObject({ what: "a.png" });
      // Another key, and the same one from somewhere else.
      await fetched(e.id, { ...agent, tokenId: "another" } as Agent);
      for (from of ["192.0.2.7", null, null]) await fetched(e.id);
      expect((await log()).map((a) => [a.tokenId, a.ip])).toEqual([["script", "10.0.0.8"], ["script", "10.0.0.8"], ["another", "10.0.0.8"], ["script", "192.0.2.7"], ["script", null]]);
      await db.ActivityEvent.where({ action: "fetched_evidence" }).updateAndCount({ createdAt: new Date(Date.now() - 61 * 60_000) });
      await fetched(e.id);
      expect(await log()).toHaveLength(6);
    });

    it("stops where the finding does", async () => {
      const f = await finding("triage", { engagementId: elsewhere });
      const e = await evidence(f.id, { createdById: "aisha" });
      for (const no of [() => readEvidence(agent, e.id, read()), () => readEvidence(agent, "nothing", read()), () => updateEvidence(agent, e.id, patch({ caption: "Mine" })), () => removeOwnEvidence(agent, e.id)]) await expect(no()).rejects.toMatchObject({ statusCode: 404, message: "That evidence doesn't exist or was deleted." });
      const own = await evidence((await finding("triage")).id);
      await db.EngagementMember.where({ userId: "recon" }).deleteAndCount();
      await expect(readEvidence(agent, own.id, read())).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe("changes in evidence", () => {
    it("is only what it added, until the finding is in review", async () => {
      const f = await finding("triage");
      const [first, mine, theirs] = [await evidence(f.id, { order: 1, createdById: "aisha" }), await evidence(f.id, { order: 2 }), await evidence(f.id, { order: 3, createdById: "night" })];
      expect(await updateEvidence(agent, mine.id, patch({ caption: "The order of somebody else", body: "403", internal: true, position: 1 }))).toMatchObject({ evidenceId: mine.id, changed: ["caption", "body", "internal", "order"], audit: { action: "edited_finding" } });
      expect((await agentReadFinding(agent, f.id)).evidence.map((e) => [e.id, e.caption, e.canUpdate])).toEqual([[mine.id, "The order of somebody else", true], [first.id, "Output", false], [theirs.id, "Output", false]]);
      for (const e of [first, theirs]) {
        await expect(updateEvidence(agent, e.id, patch({ caption: "x" }))).rejects.toMatchObject({ statusCode: 403, message: expect.stringContaining("only evidence that you added") });
        await expect(removeOwnEvidence(agent, e.id)).rejects.toMatchObject({ statusCode: 403 });
      }
      await expect(updateEvidence({ ...agent, rights: [] } as Agent, mine.id, patch({ caption: "x" }))).rejects.toMatchObject({ statusCode: 403 });
      for (const state of ["in_review", "ready", "dismissed"]) {
        there(await db.Finding.where({ id: f.id }).updateFirst({ state }));
        await expect(updateEvidence(agent, mine.id, patch({ caption: "x" })), state).rejects.toMatchObject({ statusCode: 409 });
        await expect(removeOwnEvidence(agent, mine.id), state).rejects.toMatchObject({ statusCode: 409 });
      }
      expect(await count(db.Evidence)).toBe(3);
    });

    it("has to leave something, and fit the kind of evidence", async () => {
      const f = await finding("draft");
      const http = await evidence(f.id, { kind: "http", request: "GET /", body: "" });
      await expect(updateEvidence(agent, http.id, patch({ request: " " }))).rejects.toMatchObject({ statusCode: 400 });
      await expect(updateEvidence(agent, (await evidence(f.id)).id, patch({ request: "GET /" }))).rejects.toMatchObject({ statusCode: 400, message: "request: evidence of the kind text doesn't have one." });
      expect(agentEvidencePatchSchema.safeParse({}).success).toBe(false);
      // Another file isn't put in place of it, and a finding isn't chosen.
      expect(patch({ caption: "x", assetId: "a", findingId: "b", createdById: "c" })).toEqual({ caption: "x" });
    });

    it("goes with its file, and the activity says what it was", async () => {
      const f = await finding("triage");
      const asset = await file("run.sh", "echo 1");
      const e = await evidence(f.id, { kind: "file", caption: "", body: "", assetId: asset.id });
      const { audit, ...said } = await removeOwnEvidence(agent, e.id);
      expect(said).toEqual({ evidenceId: e.id, findingId: f.id, removed: true });
      expect(audit).toMatchObject({ action: "removed_evidence", findingId: f.id, metadata: { what: "run.sh" } });
      expect(await count(db.Asset.where({ id: asset.id }))).toBe(0);
      await expect(removeOwnEvidence(agent, e.id)).rejects.toMatchObject({ statusCode: 404 });
    });

    it("in the name of a person is what came with the same key", async () => {
      const f = await finding("draft");
      const { evidenceIds } = await addEvidence(asPerson, f.id, agentEvidenceBatchSchema.parse({ evidence: [{ kind: "text", caption: "From Burp", body: "200" }] }));
      const byHand = await evidence(f.id, { createdById: "aisha" });
      expect(await updateEvidence(asPerson, evidenceIds[0]!, patch({ caption: "From Burp, again" }))).toMatchObject({ audit: { actor: { id: "aisha" } } });
      await expect(updateEvidence(asPerson, byHand.id, patch({ caption: "x" }))).rejects.toMatchObject({ statusCode: 403 });
      await expect(updateEvidence({ ...asPerson, tokenId: "another" } as Agent, evidenceIds[0]!, patch({ caption: "x" }))).rejects.toMatchObject({ statusCode: 403 });
      await expect(updateEvidence(agent, evidenceIds[0]!, patch({ caption: "x" }))).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  it("uploaded, another can't open by its address", async () => {
    const mine = await file("notes.txt", "hello");
    expect(await mayReadEvidence(mine, agent as never, null)).toBe(true);
    expect(await mayReadEvidence(mine, other as never, null)).toBe(false);
    expect(await mayReadEvidence(mine, null, null)).toBe(false);
  });

  describe("hears about", () => {
    const changes = (place: { engagementId: string } | { findingId: string } = { engagementId }, q: object = {}, who = agent) => agentListChanges(who, place, agentChangesQuery.parse(q));

    it("is what others did, with what they wrote, and not its own", async () => {
      const f = await finding("dismissed", { number: 2 });
      const say = async (body: string, authorId: string) => (await db.CommentThread.include("comments").create({ engagementId, findingId: f.id, createdById: authorId, comments: (c) => c.create({ authorId, body }) })).comments[0]!.id;
      const base = Date.now() - 600_000;
      await act("dismissed_finding", { findingId: f.id, entityType: "finding", entityId: f.id, metadata: { from: "triage", to: "dismissed", comment: await say("Only a request id.", "aisha"), secret: "x" } }, base);
      await act("commented", { findingId: f.id, actorId: "recon", metadata: { comment: await say("Mine", "recon") } }, base + 1000);
      await act("viewed_report", {}, base + 2000);
      await act("commented", { findingId: f.id, metadata: { comment: "gone", visibility: "internal" } }, base + 3000);
      const { changes: found, more } = await changes();
      expect(found).toEqual([{ at: new Date(base).toISOString(), action: "dismissed_finding", by: { name: "Aisha Rahman", kind: "human" }, finding: { id: f.id, ref: "F-02", title: "One in dismissed" }, from: "triage", to: "dismissed", text: "Only a request id." }]);
      expect(more).toBe(false);
      expect((await changes({ engagementId }, { includeOwn: "true" })).changes.map((c) => [c.text, c.own])).toEqual([["Only a request id.", undefined], ["Mine", true]]);
      expect((await changes({ findingId: f.id })).changes).toHaveLength(1);
      expect((await changes({ findingId: (await finding("draft")).id })).changes).toHaveLength(0);
    });

    it("comes in parts without leaving anything out, also of the same moment", async () => {
      const at = Date.now() - 300_000;
      const ids = [];
      for (let i = 0; i < 7; i++) ids.push((await act("updated_scope", { metadata: { what: String(i) } }, at + (i < 4 ? 0 : i * 1000))).id);
      const seen: unknown[] = [];
      let since: string | undefined;
      for (let i = 0; i < 5; i++) {
        const r = await changes({ engagementId }, { since, limit: 2 });
        seen.push(...r.changes.map((c) => c.what));
        since = r.next;
        if (!r.more) break;
      }
      expect(seen.toSorted()).toEqual(["0", "1", "2", "3", "4", "5", "6"]);
      expect(new Set(seen).size).toBe(7);
      expect((await changes({ engagementId }, { since })).changes).toEqual([]);
      await act("updated_scope", { metadata: { what: "new" } }, Date.now() - 2500);
      expect((await changes({ engagementId }, { since: new Date(at + 60_000).toISOString() })).changes.map((c) => c.what)).toEqual(["new"]);
      for (const bad of ["yesterday", "2026-99-99", "%%%"]) await expect(changes({ engagementId }, { since: bad }), bad).rejects.toMatchObject({ statusCode: 400 });
    });

    it("includes a text that was changed after the feed last said so", async () => {
      const edited = Date.now() - 120_000;
      const f = await finding("draft", { createdAt: new Date(edited - 3_600_000), lastEditedAt: new Date(edited), lastEditedById: "aisha" });
      await act("edited_finding", { findingId: f.id }, edited - 600_000);
      const since = new Date(edited - 60_000).toISOString();
      expect((await changes({ engagementId }, { since })).changes).toMatchObject([{ action: "edited_finding", by: { name: "Aisha Rahman" }, finding: { id: f.id } }]);
      there(await db.Finding.where({ id: f.id }).updateFirst({ lastEditedById: "recon", lastEditedAt: new Date(edited) }));
      expect((await changes({ engagementId }, { since })).changes).toEqual([]);
    });

    it("includes the answer to its own requests, and nobody else's", async () => {
      await db.Plugin.create({ id: "radio", events: [], accountId: "aisha", hookToken: "x" });
      for (const askedById of ["recon", "night"]) await db.PluginRequest.create({ pluginId: "radio", tool: "call_out", input: {}, state: "refused", askedById, engagementId, answer: `No, ${askedById}`, decidedById: "aisha", decidedAt: new Date(Date.now() - 60_000) });
      expect((await changes()).changes).toMatchObject([{ action: "refused_plugin", by: { name: "Aisha Rahman" }, plugin: "radio", tool: "call_out", text: "No, recon" }]);
    });

    it("never comes from an engagement it isn't in", async () => {
      const f = await finding("draft", { engagementId: elsewhere });
      await act("updated_scope", { engagementId: elsewhere });
      for (const place of [{ engagementId: elsewhere }, { findingId: f.id }, { findingId: "nothing" }]) await expect(changes(place)).rejects.toMatchObject({ statusCode: 404 });
      expect((await changes()).changes).toEqual([]);
      // A comment from there that an activity here points at stays there.
      const { comments } = await db.CommentThread.include("comments").create({ engagementId: elsewhere, findingId: f.id, createdById: "aisha", comments: (c) => c.create({ authorId: "aisha", body: "Secret" }) });
      await act("commented", { metadata: { comment: comments[0]!.id } });
      expect(JSON.stringify(await changes())).not.toContain("Secret");
    });
  });

  describe("keeps as leads", () => {
    it("is for the whole team: any agent on it can finish one", async () => {
      const { leadId, audit } = await agentAddLead(agent, engagementId, { text: "The old API still answers." });
      expect(audit).toMatchObject({ action: "added_lead", engagementId });
      expect(await openLeads(engagementId)).toBe(1);
      const f = await finding("draft", { number: 1 });
      expect(await agentListLeads(other, engagementId)).toMatchObject([{ id: leadId, text: "The old API still answers.", done: false, by: { name: "Recon agent" } }]);
      expect(await agentChangeLead(other, leadId, { outcome: "It gives away orders.", findingId: f.id })).toMatchObject({ done: true, findingId: f.id });
      expect(await openLeads(engagementId)).toBe(0);
      expect(await agentListLeads(agent, engagementId)).toEqual([]);
      expect(await agentListLeads(agent, engagementId, true)).toMatchObject([{ done: true, outcome: "It gives away orders.", finding: { ref: "F-01" } }]);
      expect(await agentChangeLead(agent, leadId, { done: false })).toMatchObject({ done: false, outcome: "It gives away orders." });
    });

    it("stays in its engagement", async () => {
      const lead = await db.EngagementNote.create({ engagementId: elsewhere, authorId: "aisha", kind: "lead", body: "x" });
      const note = await db.EngagementNote.create({ engagementId, authorId: "aisha", kind: "note", body: "x" });
      for (const no of [() => agentListLeads(agent, elsewhere), () => agentAddLead(agent, elsewhere, { text: "x" }), () => agentChangeLead(agent, lead.id, { done: true }), () => agentChangeLead(agent, note.id, { done: true })]) await expect(no()).rejects.toMatchObject({ statusCode: 404 });
      await expect(agentAddLead({ ...agent, rights: ["findings"] } as Agent, engagementId, { text: "x" })).rejects.toMatchObject({ statusCode: 403 });
      const { leadId } = await agentAddLead(agent, engagementId, { text: "x" });
      const far = await finding("draft", { engagementId: elsewhere });
      await expect(agentChangeLead(agent, leadId, { findingId: far.id })).rejects.toMatchObject({ statusCode: 400 });
      expect(await openLeads(engagementId)).toBe(1);
    });
  });

  it("imports leaves a record only when it brought something", async () => {
    const bring = (host: string, severity = "low") => runImport({ engagementId, user: agent, tool: "nuclei", fileName: "scan.jsonl", text: JSON.stringify({ "template-id": "old-tls", info: { name: "Old TLS", severity }, type: "ssl", host, "matched-at": host }) });
    const first = await bring("shop.example:443");
    expect(first).toMatchObject({ created: 1, batchId: expect.any(String), audit: { action: "imported_scan" } });
    // The same again, and one with only what is left out.
    for (const again of [await bring("shop.example:443"), await bring("shop.example:443", "info")]) expect(again).toMatchObject({ created: 0, updated: 0, batchId: null, audit: null });
    expect(await bring("api.shop.example:443")).toMatchObject({ created: 1, batchId: expect.any(String) });
    expect(await count(db.ImportBatch)).toBe(2);
    expect(await db.EngagementNote.where({ kind: "import" }).select("importId").all()).toHaveLength(2);
    expect([broughtNothing({ created: 0, updated: 0, unchanged: 3 }), broughtNothing({ created: 1, updated: 0 }), broughtNothing({ created: 0, updated: 0, attackPaths: 1 }), broughtNothing({}), broughtNothing(null)]).toEqual([true, false, false, false, false]);
  });
});
