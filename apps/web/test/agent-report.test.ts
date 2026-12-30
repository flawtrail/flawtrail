import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultReportSections, docToMarkdown, markdownToDoc, type DocNode, type TokenRight } from "@flawtrail/core";
import { addAll, closeDb, count, each, json, sql, there } from "@flawtrail/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testDatabase } from "../../worker/test/database";

// What an agent may do with the report around the findings: read it, write in a section and
// add one, and that nobody delivers it without knowing. Against a real PostgreSQL in a
// database of its own; skipped without DATABASE_URL.

await testDatabase("_agent_report_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { addSection, agentReadReport, writeSection } = utils as typeof import("../server/utils/agent-report");
const { AGENT_TEXT_MAX, agentNewSectionSchema, agentSectionSchema } = utils as typeof import("../server/utils/agent-tools");
const { assertSectionsKnown, unreadSections } = utils as typeof import("../server/utils/report-sections");
const { collabRooms, replaceFragment } = utils as typeof import("../server/utils/collab");
const { throttleKey } = utils as typeof import("../server/utils/rate-limit");
const { ACCOUNT, accountOf } = utils as typeof import("../server/utils/auth");
type Agent = Parameters<typeof writeSection>[0];

const refused = (statusCode: number, part = "") => ({ statusCode, message: expect.stringContaining(part) });
const OFF = "AI is turned off";

describe.skipIf(!hasDb)("an agent that writes the report", () => {
  let uploads: string;
  let shop: string;
  let bank: string;

  const account = async (id: string) => accountOf(there(await db.User.where({ id }).with(ACCOUNT).first()));
  const session = async (id = "recon", rights: TokenRight[] = ["report"]) => ({ ...(await account(id)), rights, tokenId: `key-of-${id}` }) as Agent;
  /** Something that writes in Aisha's name: an app, or her own key. */
  const inName = async (more: object = {}) => ({ ...(await account("recon")), rights: ["report"], tokenId: "key-of-aisha", actsFor: { ...(await account("aisha")), app: "Claude Code", everywhere: true, engagementIds: [], direct: true, endsAt: null, aiBlockedLabels: [], ...more } }) as Agent;
  const sections = async (agent: Agent, at = shop) => (await agentReadReport(agent, at)).sections;
  const named = async (agent: Agent, title: string, at = shop) => (await sections(agent, at)).find((s) => s.title === title)!;
  const write = async (agent: Agent, sectionId: string, text: string, more: object = {}, at = shop) =>
    writeSection(agent, sectionId, agentSectionSchema.parse({ text, revision: (await sections(agent, at)).find((s) => s.sectionId === sectionId)?.revision ?? "x", ...more }));
  const add = (agent: Agent, more: object = {}, at = shop) => addSection(agent, at, agentNewSectionSchema.parse({ title: "What we saw", text: "Calm.", ...more }));
  const content = async (id: string) => (there(await db.ReportSection.first({ id }))).content as unknown as DocNode;
  const types = (d: DocNode) => d.content!.map((n) => n.type);
  const titles = async (at = shop) => (await db.ReportSection.where({ engagementId: at }).orderBy((r) => r.order.asc()).select("title").all()).map((s) => s.title);
  const versions = (sectionId: string) => db.ReportSectionVersion.where({ sectionId }).orderBy((r) => r.number.asc()).all();

  beforeAll(async () => {
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "agent-report-"));
  });
  beforeEach(async () => {
    await db.run(sql`TRUNCATE "User", "Role", "Engagement", "Finding", "Customer", "ActivityEvent", "Counter", "OrgSettings" CASCADE`);
    await db.Role.create({ id: "tester", key: "tester", name: "Tester", permissions: ["findings.write"] });
    await db.Role.create({ id: "agent", key: "agent", name: "AI agent", permissions: ["agent.submit"] });
    for (const [id, name] of [["aisha", "Aisha Rahman"], ["jonas", "Jonas Lie"]] as const) await db.User.create({ id, email: `${id}@fjord.example`, name, roleId: "tester" });
    for (const id of ["recon", "fuzz"]) await db.User.create({ id, email: `${id}@agents.invalid`, name: `${id} agent`, kind: "agent", roleId: "agent", ownerId: "aisha" });
    const engagement = async (code: string, team: string[]) =>
      (
        await db.Engagement.create({
          code, title: code, type: "web_app", status: "reporting", language: "nb", createdById: "aisha",
          members: each(team.map((userId) => ({ userId, role: userId === "aisha" ? "lead" : "agent" }))),
          sections: each(defaultReportSections().map((s, order) => ({ title: s.title, role: s.role, content: json(s.content), order }))),
        })
      ).id;
    shop = await engagement("PT-26-001", ["aisha", "recon"]);
    bank = await engagement("PT-26-002", ["aisha", "fuzz"]);
  });
  afterAll(async () => {
    await closeDb();
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  it("reads the sections in order, with what stays as it is, and what nobody has written", async () => {
    const recon = await session();
    const got = await agentReadReport(recon, shop);
    expect(got).toMatchObject({ engagementId: shop, language: "nb", canWrite: true });
    expect(got.audit).toEqual({ action: "fetched_report", entityType: "engagement", entityId: shop, engagementId: shop, metadata: { code: "PT-26-001", title: "PT-26-001" } });
    expect(got.sections.map((s) => s.title)).toEqual(await titles());
    expect(got.sections[0]).toMatchObject({ title: "Executive summary", guideOnly: true, keeps: ["Component, severity-summary"], text: expect.stringMatching(/first\.\]\n\n\{\{keep 1: Component, severity-summary\}\}$/) });
    // The text about the ratings is one to keep.
    expect(got.sections.filter((s) => "guideOnly" in s).map((s) => s.title)).toEqual(["Executive summary", "Scope and approach"]);
    expect(got.sections[0]).not.toHaveProperty("changedBy");
    expect((await agentReadReport(recon, shop, got.sections[1]!.sectionId)).sections).toEqual([got.sections[1]]);
    await expect(agentReadReport(recon, shop, (await sections(await session("fuzz"), bank))[0]!.sectionId)).rejects.toMatchObject(refused(404));
  });

  it("knows what nobody has written in every language of reports", async () => {
    await db.ReportSection.where({ engagementId: shop }).deleteAndCount();
    for (const [order, s] of defaultReportSections("nb").entries()) await db.ReportSection.create({ engagementId: shop, title: s.title, role: s.role, content: json(s.content), order });
    const got = await agentReadReport(await session(), shop);
    expect(got.sections.map((s) => [s.title, "guideOnly" in s])).toEqual([["Sammendrag", true], ["Omfang og fremgangsmåte", true], ["Oversikt over funn", false], ["Funn", false], ["Alvorlighetsgrader", false]]);
  });

  it("writes in the live text, keeps the components, and leaves what was there as a version", async () => {
    const recon = await session();
    const { sectionId, text } = await named(recon, "Executive summary");
    const before = await content(sectionId);
    const { audit, ...said } = await write(recon, sectionId, "The shop holds up well.\n\n{{keep 1}}\n\n1. Fix `checkout`\n2. Then the rest");
    expect(said).toMatchObject({ sectionId, changed: true, keeps: ["Component, severity-summary"], message: expect.stringContaining("before the report is delivered") });
    expect(said).not.toHaveProperty("guideOnly");
    expect(audit).toEqual({ action: "edited_report", entityType: "engagement", entityId: shop, engagementId: shop, metadata: { section: "Executive summary" } });
    expect(types(await content(sectionId))).toEqual(["paragraph", "componentBlock", "orderedList"]);
    expect(await versions(sectionId)).toMatchObject([{ number: 1, kind: "before", createdById: null, content: before }, { number: 2, kind: "agent", createdById: "recon", via: "", readAt: null }]);
    // Without the line it is still there, and the answer says so.
    expect(await write(recon, sectionId, "Only this.")).toMatchObject({ message: expect.stringContaining("You didn't mention Component, severity-summary") });
    expect(types(await content(sectionId))).toEqual(["paragraph", "componentBlock"]);
    // The same again changes nothing.
    const now = await named(recon, "Executive summary");
    expect(await write(recon, sectionId, now.text!)).toMatchObject({ changed: false, revision: now.revision, audit: null });
    expect(await versions(sectionId)).toHaveLength(3);
    expect(text).toContain("Summarise");
  });

  it("adds to the end of a text, and a section where it belongs", async () => {
    const recon = await session();
    const { sectionId, text } = await named(recon, "Scope and approach");
    await write(recon, sectionId, "- One more\n- And another", { mode: "append" });
    expect((await named(recon, "Scope and approach")).text).toBe(`${text}\n\n- One more\n- And another`);
    await expect(write(recon, sectionId, "{{keep 1}}", { mode: "append" })).rejects.toMatchObject(refused(400, "keep 1"));

    const was = await titles();
    const made = await add(recon, { after: sectionId, text: "What went **well**." });
    expect(made).toMatchObject({ title: "What we saw", text: "What went **well**.", audit: { metadata: { added: "What we saw" } } });
    await add(recon, { title: "First", after: "start" });
    await add(recon, { title: "Last" });
    expect(await titles()).toEqual(["First", ...was.slice(0, was.indexOf("Scope and approach") + 1), "What we saw", ...was.slice(was.indexOf("Scope and approach") + 1), "Last"]);
    expect(await versions(made.sectionId)).toMatchObject([{ number: 1, kind: "agent" }]);
    // And it can go on in what it made.
    expect(await write(recon, made.sectionId, "Better.")).toMatchObject({ changed: true });
    await expect(add(recon, { after: "nowhere" })).rejects.toMatchObject(refused(404, "after"));
    await addAll(db, "ReportSection", Array.from({ length: 60 - (await titles()).length }, (_, i) => ({ engagementId: shop, title: `S${i}`, content: json(markdownToDoc("x")), order: 100 + i })));
    await expect(add(recon)).rejects.toMatchObject(refused(409, "60 sections"));
  });

  it("reads what a section is, and says it of its own and of others", async () => {
    const recon = await session();
    const roles = async () => (await sections(recon)).map((s) => s.role);
    expect(await roles()).toEqual(["executive-summary", "scope", "", "findings", "appendix"]);
    const { sectionId, revision, text } = await named(recon, "Summary of findings");
    const only = async (role: unknown, more: object = {}) => writeSection(recon, sectionId, agentSectionSchema.parse({ role, revision, ...more }));
    const { audit, ...said } = await only("findings");
    expect(said).toMatchObject({ role: "findings", revision, text, changed: true });
    expect(audit).toMatchObject({ action: "edited_report", metadata: { section: "Summary of findings", role: { from: "", to: "findings" } } });
    // The text is what it was, so there is nothing to compare or to put back.
    expect(await versions(sectionId)).toEqual([]);
    expect(await only("findings")).toMatchObject({ changed: false, audit: null });
    expect(await only("", { text: "New." })).toMatchObject({ role: "", changed: true });
    expect(await versions(sectionId)).toHaveLength(2);
    await expect(only("conclusion")).rejects.toMatchObject(refused(409, "Somebody changed this section"));
    expect(await add(recon, { role: "method" })).toMatchObject({ role: "method" });
    expect(await add(recon, { title: "Another" })).toMatchObject({ role: "" });
    expect(await roles()).toEqual(["executive-summary", "scope", "", "findings", "appendix", "method", ""]);
    const now = (await named(recon, "Summary of findings")).revision;
    await expect(writeSection(recon, sectionId, agentSectionSchema.parse({ revision: now }))).rejects.toMatchObject(refused(400, "text, role or both"));
    for (const role of ["Executive summary", "colophon", null, 1]) expect(agentSectionSchema.safeParse({ revision: now, role }).success).toBe(false);
    await expect(writeSection(await session("recon", ["findings"]), sectionId, agentSectionSchema.parse({ revision: now, role: "scope" }))).rejects.toMatchObject(refused(403));
    await expect(writeSection(await session("fuzz"), sectionId, agentSectionSchema.parse({ revision: now, role: "scope" }))).rejects.toMatchObject(refused(404));
  });

  it("writes over nothing that somebody changed since, wherever they are in it", async () => {
    const recon = await session();
    const { sectionId, revision } = await named(recon, "Executive summary");
    const other = await named(recon, "Scope and approach");
    await replaceFragment(`report:${shop}`, sectionId, markdownToDoc("Aisha wrote this."), "aisha");
    await expect(write(recon, sectionId, "Mine", { revision })).rejects.toMatchObject({ ...refused(409, "Somebody changed this section"), data: { code: "changed", now: { text: "Aisha wrote this.", revision: expect.not.stringMatching(revision) } } });
    expect(docToMarkdown(await content(sectionId))).toBe("Aisha wrote this.");
    expect(await versions(sectionId)).toEqual([]);
    // What she does in one section is no concern of another.
    expect(await write(recon, other.sectionId, "Mine", { revision: other.revision })).toMatchObject({ changed: true });
    const now = (await named(recon, "Executive summary")).revision;
    const both = await Promise.allSettled(["One", "Two"].map((t) => write(recon, sectionId, t, { revision: now })));
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("needs the permission, and an engagement it was let in to", async () => {
    const recon = await session();
    const { sectionId, revision } = await named(recon, "Executive summary");
    const all = (agent: Agent) => [() => agentReadReport(agent, shop), () => writeSection(agent, sectionId, agentSectionSchema.parse({ revision, text: "x" })), () => add(agent)];
    for (const without of [await session("recon", ["findings", "log", "imports", "engagements"]), await session("recon", [])]) for (const go of all(without)) await expect(go()).rejects.toMatchObject(refused(403));
    // Nothing tells an agent from elsewhere that they are there.
    const [read, change, more] = all(await session("fuzz"));
    await expect(read!()).rejects.toMatchObject(refused(404, "That engagement"));
    await expect(change!()).rejects.toMatchObject(refused(404, "That section doesn't exist"));
    await expect(more!()).rejects.toMatchObject(refused(404, "That engagement"));
    await expect(writeSection(recon, "nothing", agentSectionSchema.parse({ revision, text: "x" }))).rejects.toMatchObject(refused(404, "That section doesn't exist"));
    expect(await count(db.ReportSectionVersion)).toBe(0);
  });

  it("does nothing once the report was delivered, or its engagement locked, but can still read it", async () => {
    const recon = await session();
    const key = await inName();
    const { sectionId, revision } = await named(recon, "Executive summary");
    for (const status of ["delivered", "closed"]) {
      there(await db.Engagement.where({ id: shop }).updateFirst({ status }));
      for (const who of [recon, key]) {
        expect(await agentReadReport(who, shop)).toMatchObject({ canWrite: false, why: expect.stringContaining("deliver a new version") });
        await expect(writeSection(who, sectionId, agentSectionSchema.parse({ revision, text: "x" }))).rejects.toMatchObject(refused(409, status));
        await expect(add(who)).rejects.toMatchObject(refused(409, status));
      }
    }
    there(await db.Engagement.where({ id: shop }).updateFirst({ status: "reporting", lock: "locking" }));
    await expect(writeSection(recon, sectionId, agentSectionSchema.parse({ revision, text: "x" }))).rejects.toMatchObject({ statusCode: expect.toSatisfy((n: number) => [409, 423].includes(n)) });
    expect(await count(db.ReportSectionVersion)).toBe(0);
  });

  it("stays out of it where AI is turned off, except for somebody's own key", async () => {
    const recon = await session();
    const { sectionId, revision } = await named(recon, "Executive summary");
    await db.OrgSettings.upsert({ create: { id: "org", aiBlockedLabels: ["secret"] }, update: { aiBlockedLabels: ["secret"] }, conflictOn: ["id"] });
    for (const off of [{ aiExcluded: true }, { aiExcluded: false, label: "secret" }]) {
      there(await db.Engagement.where({ id: shop }).updateFirst(off));
      await expect(agentReadReport(recon, shop)).rejects.toMatchObject(refused(403, OFF));
      await expect(writeSection(recon, sectionId, agentSectionSchema.parse({ revision, text: "x" }))).rejects.toMatchObject(refused(403, OFF));
      await expect(add(recon)).rejects.toMatchObject(refused(403, OFF));
      expect(await agentReadReport(await inName({ aiBlockedLabels: null }), shop)).toMatchObject({ canWrite: true });
    }
  });

  it("in somebody's name does what they may there, and says whose it was", async () => {
    const key = await inName();
    const { sectionId, revision } = await named(key, "Executive summary");
    expect(await writeSection(key, sectionId, agentSectionSchema.parse({ revision, text: "For Aisha." }))).toMatchObject({ audit: { actor: { id: "aisha" } } });
    expect((await versions(sectionId))[1]).toMatchObject({ createdById: "aisha", via: "Claude Code" });
    expect([...(await unreadSections(shop)).values()]).toMatchObject([{ version: 2, since: 1, by: "Aisha Rahman", via: "Claude Code" }]);
    // She was taken off the team since.
    there(await db.EngagementMember.where({ engagementId: shop, userId: "aisha" }).deleteFirst());
    await expect(writeSection(await inName(), sectionId, agentSectionSchema.parse({ revision, text: "Late" }))).rejects.toMatchObject({ statusCode: expect.toSatisfy((n: number) => [403, 404].includes(n)) });
    expect(docToMarkdown(await content(sectionId))).toContain("For Aisha.");
  });

  it("brings in nothing but text", async () => {
    const recon = await session();
    const { sectionId } = await named(recon, "Scope and approach");
    const id = "cm00000000000000000000000";
    await write(recon, sectionId, ['<script>alert(1)</script><img src=x onerror="alert(1)">', "[click](javascript:alert(1)) and [this](data:text/html,x) and [that](https://ok.example/a)", "<b>bold</b> & {{keep}} and <!-- a comment -->", "```html\n<script>1</script>\n```"].join("\n\n"));
    const all = JSON.stringify(await content(sectionId));
    expect(all.match(/"href":"[^"]*"/g)).toEqual(['"href":"https://ok.example/a"']);
    expect(types(await content(sectionId)).filter((t) => !["paragraph", "codeBlock"].includes(t)).every((t) => t === "componentBlock")).toBe(true);
    expect(all).toContain("<script>alert(1)</script>"); // As words to read.
    for (const picture of ["https://evil.example/x.png", `/api/assets/${id}`, `evidence:${id}`, "data:image/png;base64,AAAA"]) await expect(write(recon, sectionId, `Look:\n\n![x](${picture})`), picture).rejects.toMatchObject(refused(400, "picture"));
    expect(JSON.stringify(await content(sectionId))).toBe(all);
    expect(agentSectionSchema.safeParse({ revision: "x", text: "a".repeat(AGENT_TEXT_MAX + 1) }).success).toBe(false);
    for (const nothing of ["", "  \n "]) expect(agentSectionSchema.safeParse({ revision: "x", text: nothing }).success).toBe(false);
  });

  it("is held back after 120 changes in an hour", async () => {
    const recon = await session();
    const { sectionId, revision } = await named(recon, "Executive summary");
    for (let i = 0; i < 119; i++) await throttleKey("agent-report:recon", { limit: 120, windowMs: 60 * 60_000, lockMs: 60_000 });
    const { revision: next } = await writeSection(recon, sectionId, agentSectionSchema.parse({ revision, text: "The last" }));
    await expect(writeSection(recon, sectionId, agentSectionSchema.parse({ revision: next, text: "One more" }))).rejects.toMatchObject({ statusCode: 429 });
  });

  describe("and the people who deliver it", () => {
    const deliver = (known: Record<string, number>) => db.transaction((tx) => assertSectionsKnown(tx, shop, known));

    it("were told of all that nobody has read", async () => {
      const recon = await session();
      await deliver({});
      const { sectionId } = await named(recon, "Executive summary");
      await write(recon, sectionId, "One");
      await write(recon, sectionId, "Two");
      const added = await add(recon);
      const unread = await unreadSections(shop);
      expect(Object.fromEntries(unread)).toMatchObject({ [sectionId]: { version: 3, since: 1, by: "recon agent" }, [added.sectionId]: { version: 1, since: 0 } });
      expect(await named(recon, "Executive summary")).toMatchObject({ changedBy: "recon agent", waitsToBeRead: true });
      // They saw the first change, not the second.
      for (const known of [{}, { [sectionId]: 2, [added.sectionId]: 1 }, { [sectionId]: 3 }]) await expect(deliver(known)).rejects.toMatchObject({ statusCode: 409, data: { code: "sections" } });
      expect((await unreadSections(shop)).size).toBe(2);
      await deliver({ [sectionId]: 3, [added.sectionId]: 1 });
      expect((await unreadSections(shop)).size).toBe(0);
      expect((await unreadSections(bank)).size).toBe(0);
      // What a person writes in between doesn't hide that.
      await write(recon, sectionId, "Three");
      await replaceFragment(`report:${shop}`, sectionId, markdownToDoc("Aisha, after that"), "aisha");
      await write(recon, sectionId, "Four");
      expect((await versions(sectionId)).map((v) => v.kind)).toEqual(["before", "agent", "agent", "agent", "before", "agent"]);
      expect((await unreadSections(shop)).get(sectionId)).toMatchObject({ version: 6, since: 3 });
    });

    it("can put an earlier text back, and undo that", async () => {
      const recon = await session();
      const { sectionId } = await named(recon, "Executive summary");
      const was = docToMarkdown(await content(sectionId));
      await write(recon, sectionId, "Written by an agent.");
      const restore = (await import("../server/api/sections/[id]/versions/[n]/restore.post")).default as unknown as (e: unknown) => Promise<unknown>;
      const put = async (n: number) => {
        const recorded: unknown[] = [];
        vi.stubGlobal("requireSection", async () => ({ section: { id: sectionId, engagementId: shop, title: "Executive summary" }, user: await account("aisha") }));
        vi.stubGlobal("param", () => String(n));
        vi.stubGlobal("recordActivity", async (_: unknown, a: unknown) => void recorded.push(a));
        try {
          await restore({});
        } finally {
          for (const name of ["requireSection", "param", "recordActivity"]) vi.stubGlobal(name, utils[name]);
        }
        return recorded;
      };
      expect(await put(1)).toMatchObject([{ action: "edited_report", metadata: { restored: "Executive summary" } }]);
      expect(docToMarkdown(await content(sectionId))).toBe(was);
      expect(await versions(sectionId)).toMatchObject([{ kind: "before" }, { kind: "agent", readAt: expect.any(Date) }, { kind: "restore", createdById: "aisha" }]);
      expect((await unreadSections(shop)).size).toBe(0);
      await put(2);
      expect(docToMarkdown(await content(sectionId))).toContain("Written by an agent.");
      await expect(put(99)).rejects.toMatchObject(refused(404));
    });
  });

  it("is seen in a room that is open, and what is written there at the same time stays", async () => {
    const recon = await session();
    const [summary, scope] = [await named(recon, "Executive summary"), await named(recon, "Scope and approach")];
    await collabRooms.change(`report:${shop}`, { change: async () => ({ [scope.sectionId]: markdownToDoc("Typed by Jonas.") }), done: async () => undefined });
    await Promise.all([write(recon, summary.sectionId, "From an agent."), replaceFragment(`report:${shop}`, scope.sectionId, markdownToDoc("Typed by Jonas, and more."), "jonas")]);
    expect((await named(recon, "Executive summary")).text).toContain("From an agent.");
    expect((await named(recon, "Scope and approach")).text).toBe("Typed by Jonas, and more.");
  });
});
