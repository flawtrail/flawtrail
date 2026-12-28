import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NARRATIVE_KEYS, docPlainText, docToMarkdown, markdownToDoc, type DocNode, type TokenRight } from "@flawtrail/core";
import type { PrismaClient } from "@flawtrail/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testDatabase } from "../../worker/test/database";

// What an agent may change about a finding and a report in the inbox, and that nobody
// decides about a text they haven't read. Against a real PostgreSQL in a database of its
// own; skipped without DATABASE_URL.

await testDatabase("_agent_edit_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { agentListFindings, agentReadFinding, listReportsOf, reportToInbox, submitFinding, addEvidence } = utils as typeof import("../server/utils/agent");
const { agentChanges, assertSeen, updateFinding, updateInboxReport } = utils as typeof import("../server/utils/agent-edit");
const { agentEvidenceBatchSchema, agentFindingSchema, agentFindingUpdateSchema, agentReportSchema, agentReportUpdateSchema } = utils as typeof import("../server/utils/agent-tools");
const { acceptFinding } = utils as typeof import("../server/utils/findings");
const { decideInboxItem } = utils as typeof import("../server/utils/inbox");
const { replaceFragment } = utils as typeof import("../server/utils/collab");
const { ACCOUNT, accountOf } = utils as typeof import("../server/utils/auth");
type Agent = Parameters<typeof updateFinding>[0];

const refused = (statusCode: number, part = "") => ({ statusCode, message: expect.stringContaining(part) });
const PLACEHOLDER = "Handed in on Bugcrowd, which doesn’t give the text to other programs. Copy it from there: https://bugcrowd.com/submissions/1";

describe.skipIf(!hasDb)("an agent that changes a finding", () => {
  let prisma: PrismaClient;
  let uploads: string;
  let shop: string;
  let bank: string;

  const account = async (id: string) => accountOf(await prisma.user.findUniqueOrThrow({ where: { id }, select: ACCOUNT }));
  /** A session of an agent, with a key of its own. */
  const session = async (id: string, rights: TokenRight[] = ["findings"], tokenId = `key-of-${id}`) => ({ ...(await account(id)), rights, tokenId }) as Agent;
  /** A key that writes in Aisha's name. */
  const inName = async (tokenId = "key-of-aisha", rights: TokenRight[] = ["findings"]) =>
    ({ ...(await account("recon")), rights, tokenId, actsFor: { ...(await account("aisha")), app: "Claude Code", everywhere: true, engagementIds: [], direct: true, endsAt: null, aiBlockedLabels: [] } }) as Agent;
  const submit = (agent: Agent, more: object = {}, at = shop) => submitFinding(agent, at, agentFindingSchema.parse({ title: "Orders of others", description: "Any customer can read them.", severity: "high", affected: ["https://shop.example/a"], fingerprint: "idor", ...more }));
  const change = async (agent: Agent, id: string, sent: object, revision?: string) => updateFinding(agent, id, agentFindingUpdateSchema.parse({ revision: revision ?? (await agentReadFinding(agent, id)).revision, ...sent }));
  const row = (id: string) => prisma.finding.findUniqueOrThrow({ where: { id } });
  const text = async (id: string, k: (typeof NARRATIVE_KEYS)[number]) => docToMarkdown((await row(id))[k] as DocNode | null);
  const doc = (s: string) => markdownToDoc(s, { full: true }) as object;
  /** As an import or a plugin makes it. */
  const imported = (state = "draft", more: object = {}) => prisma.finding.create({ data: { engagementId: shop, title: "The reset link works twice", severity: "medium", state, source: "import", sourceDetail: "Bugcrowd", createdById: "aisha", number: 7, description: doc(PLACEHOLDER), references: ["https://bugcrowd.com/submissions/1"], ...more } });
  const versions = (findingId: string) => prisma.findingVersion.findMany({ where: { findingId }, orderBy: { number: "asc" }, select: { number: true, kind: true, createdById: true, via: true } });
  const log = (action: string, findingId: string, tokenId: string | null) => prisma.activityEvent.create({ data: { action, entityType: "finding", entityId: findingId, findingId, engagementId: shop, tokenId } });

  beforeAll(async () => {
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "agent-edit-"));
    prisma = (await import("@flawtrail/db")).getPrisma();
    vi.stubGlobal("prisma", prisma);
  });
  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE "User", "Role", "Engagement", "Finding", "Customer", "InboxItem", "ActivityEvent", "Counter", "OrgSettings" CASCADE`;
    await prisma.role.create({ data: { id: "tester", key: "tester", name: "Tester", permissions: ["findings.write", "comments.write"] } });
    await prisma.role.create({ data: { id: "agent", key: "agent", name: "AI agent", permissions: ["agent.submit"] } });
    await prisma.user.create({ data: { id: "aisha", email: "aisha@fjord.example", name: "Aisha Rahman", roleId: "tester" } });
    for (const id of ["recon", "fuzz"]) await prisma.user.create({ data: { id, email: `${id}@agents.invalid`, name: `${id} agent`, kind: "agent", roleId: "agent", ownerId: "aisha" } });
    const engagement = async (code: string, agents: string[], more: object = {}) =>
      (await prisma.engagement.create({ data: { code, title: code, type: "web_app", status: "active", createdById: "aisha", members: { create: [{ userId: "aisha", role: "lead" }, ...agents.map((userId) => ({ userId, role: "agent" }))] }, ...more } })).id;
    shop = await engagement("PT-26-001", ["recon", "fuzz"]);
    bank = await engagement("PT-26-002", ["fuzz"]);
  });
  afterAll(async () => {
    await prisma?.$disconnect();
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  describe("its own, while it waits in triage", () => {
    it("changes all that it could send", async () => {
      const recon = await session("recon");
      const { findingId, revision } = await submit(recon);
      expect((await agentReadFinding(recon, findingId)).canUpdate).toEqual(expect.arrayContaining(["title", "severity", "affected", "system", "description", "steps"]));
      const { audit, ...said } = await change(recon, findingId, { title: "Orders of other customers", cvssVector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N", cwe: "CWE-639", affected: ["https://shop.example/b"], description: "Any customer can read them:\n\n1. Open `__data.json`\n2. Change **the number**" }, revision);
      expect(said).toMatchObject({ findingId, state: "triage", severity: "medium", left: [], message: expect.stringContaining("kept as a version") });
      expect(said.changed.sort()).toEqual(["affected", "cvssVector", "cwe", "description", "severity", "title"]);
      expect(audit).toMatchObject({ action: "changed_severity", findingId, metadata: { from: "high", to: "medium" } });
      expect(await row(findingId)).toMatchObject({ title: "Orders of other customers", cwe: "639", affected: ["https://shop.example/b"], lastEditedById: "recon", plainText: expect.stringContaining("Change the number") });
      expect(((await row(findingId)).description as { content: { type: string }[] }).content.map((n) => n.type)).toEqual(["paragraph", "orderedList"]);
      expect(await text(findingId, "description")).toBe("Any customer can read them:\n\n1. Open `__data.json`\n2. Change **the number**");
      expect(await versions(findingId)).toMatchObject([{ kind: "first", createdById: null }, { kind: "agent", createdById: "recon", via: "" }]);
    });

    it("does it with any key of the same agent, and not with those of another", async () => {
      const { findingId } = await submit(await session("recon"));
      expect(await change(await session("recon", ["findings"], "another-key"), findingId, { title: "Better" })).toMatchObject({ changed: ["title"] });
      const fuzz = await session("fuzz");
      expect((await agentReadFinding(fuzz, findingId)).canUpdate).not.toContain("title");
      await expect(change(fuzz, findingId, { title: "Mine now" })).rejects.toMatchObject(refused(403, "Edit the report"));
      await expect(change(fuzz, findingId, { description: "Mine now" })).rejects.toMatchObject(refused(403, "comment"));
      expect(await row(findingId)).toMatchObject({ title: "Better" });
      expect(await text(findingId, "description")).toBe("Any customer can read them.");
      // What the first agent left empty is for anybody to fill in.
      expect(await change(fuzz, findingId, { impact: "All orders.", title: "Mine now" })).toMatchObject({ changed: ["impact"], left: ["title"] });
    });

    it("can't once somebody decided, and says what to do then", async () => {
      const recon = await session("recon");
      const { findingId, revision } = await submit(recon);
      for (const [data, part] of [[{ state: "dismissed" }, "submit it again"], [{ state: "in_review" }, "Write a comment"], [{ state: "ready" }, "Write a comment"], [{ state: "ready", releasedAt: new Date() }, "released to its owners"]] as const) {
        await prisma.finding.update({ where: { id: findingId }, data });
        await expect(change(recon, findingId, { title: "Late" }, revision), data.state).rejects.toMatchObject(refused(409, part));
        expect(await agentReadFinding(recon, findingId)).toMatchObject({ canUpdate: [], why: expect.stringContaining(part) });
      }
      // Accepted: what it wrote stays its own to correct, and the rest is the team's.
      await prisma.finding.update({ where: { id: findingId }, data: { state: "draft", releasedAt: null } });
      await expect(change(recon, findingId, { title: "Late" })).rejects.toMatchObject(refused(403, "Edit the report"));
      expect(await versions(findingId)).toEqual([]);
    });

    it("says that sending it again changes no text, and how to", async () => {
      const recon = await session("recon");
      const { findingId } = await submit(recon);
      expect((await submit(recon)).message).not.toContain("update_finding");
      expect(await submit(recon, { description: "A better text" })).toMatchObject({ findingId, merged: true, message: expect.stringContaining("The text wasn't changed. Use update_finding to change it.") });
      expect(await text(findingId, "description")).toBe("Any customer can read them.");
    });

    it("writes over nothing that somebody else changed since", async () => {
      const recon = await session("recon");
      const { findingId, revision } = await submit(recon);
      await replaceFragment(`finding:${findingId}`, "description", doc("Aisha wrote this.") as DocNode, "aisha");
      await expect(change(recon, findingId, { description: "Mine" }, revision)).rejects.toMatchObject({ ...refused(409, "Somebody changed this finding"), data: { code: "changed", now: { description: "Aisha wrote this." } } });
      expect(await text(findingId, "description")).toBe("Aisha wrote this.");
      // Two of its own runs at once: one of them is told to read again.
      const now = (await agentReadFinding(recon, findingId)).revision;
      const both = await Promise.allSettled([change(recon, findingId, { title: "One" }, now), change(recon, findingId, { title: "Two" }, now)]);
      expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    });
  });

  describe("a finding of somebody else", () => {
    it("that came from a platform gets its texts, and what a person wrote there stays", async () => {
      const recon = await session("recon");
      const { id } = await imported();
      expect(await agentReadFinding(recon, id)).toMatchObject({ canUpdate: expect.arrayContaining(["description", "impact", "steps", "recommendation"]), empty: expect.arrayContaining(["impact", "steps"]) });
      expect((await agentListFindings(recon, shop)).find((f) => f.id === id)).toMatchObject({ canUpdate: expect.arrayContaining(["description"]) });

      const said = await change(recon, id, { description: "The link in the mail works twice.", impact: "Somebody else's account.", steps: "1. Ask for a link\n2. Open it twice" });
      expect(said).toMatchObject({ state: "draft", changed: ["description", "impact", "steps"], left: [] });
      expect(await text(id, "steps")).toBe("1. Ask for a link\n2. Open it twice");
      // The text from before is there to go back to, and people see who filled it in.
      const first = await prisma.findingVersion.findFirstOrThrow({ where: { findingId: id, kind: "first" } });
      expect(docPlainText((first.snapshot as { description: DocNode }).description)).toContain("Handed in on Bugcrowd");
      expect((await agentChanges({ id })).get(id)).toMatchObject({ version: 2, since: 1, by: "recon agent", via: "" });

      // It can still correct its own words.
      expect(await change(recon, id, { impact: "Anybody's account." })).toMatchObject({ changed: ["impact"] });
      // Then a person edits the impact.
      await replaceFragment(`finding:${id}`, "impact", doc("Every account, admins too.") as DocNode, "aisha");
      expect((await agentReadFinding(recon, id)).canUpdate).not.toContain("impact");
      expect(await change(recon, id, { impact: "Mine again", steps: "1. Ask for a link" })).toMatchObject({ changed: ["steps"], left: ["impact"], message: expect.stringContaining("Edit the report") });
      await expect(change(recon, id, { impact: "Mine again" })).rejects.toMatchObject(refused(403, "impact has something in it already"));
      expect(await text(id, "impact")).toBe("Every account, admins too.");
      // Nor what a person emptied, or put back.
      await expect(change(await session("fuzz"), id, { steps: "Mine" })).rejects.toMatchObject(refused(403));
      expect(await change(await session("fuzz", ["report"]), id, { impact: "With the permission." })).toMatchObject({ changed: ["impact"], left: [] });
    });

    it("gets more of what is affected, and loses none of it", async () => {
      const recon = await session("recon");
      const { id } = await imported("draft", { affected: ["https://shop.example/a"], severity: "low" });
      expect(await change(recon, id, { affected: ["https://shop.example/a", "https://shop.example/b"], cwe: "640", severity: "critical" })).toMatchObject({ changed: ["cwe", "affected"], left: ["severity"] });
      await expect(change(recon, id, { affected: ["https://shop.example/c"] })).rejects.toMatchObject(refused(403));
      expect(await addEvidence(recon, id, agentEvidenceBatchSchema.parse({ evidence: [{ kind: "text", caption: "Here too", body: "200" }], affected: ["https://shop.example/c"] }))).toMatchObject({ addedAffected: 1 });
      expect(await row(id)).toMatchObject({ severity: "low", cwe: "640", affected: ["https://shop.example/a", "https://shop.example/b", "https://shop.example/c"] });
      await change(await session("recon", ["report"]), id, { affected: ["https://shop.example/c"] });
      expect((await row(id)).affected).toEqual(["https://shop.example/c"]);
    });

    it("that somebody wrote by hand has only what is empty for it", async () => {
      const recon = await session("recon");
      const f = await prisma.finding.create({ data: { engagementId: shop, title: "Hers", severity: "high", state: "draft", source: "manual", createdById: "aisha", description: doc("Hers.") } });
      await expect(change(recon, f.id, { description: "Mine" })).rejects.toMatchObject(refused(403));
      expect(await change(recon, f.id, { recommendation: "Check who asks." })).toMatchObject({ changed: ["recommendation"] });
    });

    it("on another engagement, or without the permission, isn't there or stays as it is", async () => {
      const [recon, fuzz] = [await session("recon"), await session("fuzz")];
      const { findingId, revision } = await submit(fuzz, {}, bank);
      await expect(change(recon, findingId, { title: "Mine" }, revision)).rejects.toMatchObject(refused(404));
      const mine = await submit(recon);
      for (const rights of [[], ["log", "imports"]] as TokenRight[][]) await expect(change(await session("recon", rights), mine.findingId, { title: "x" }, mine.revision)).rejects.toMatchObject(refused(403));
      await prisma.engagement.update({ where: { id: shop }, data: { status: "closed" } });
      await expect(change(recon, mine.findingId, { title: "x" }, mine.revision)).rejects.toMatchObject({ statusCode: expect.any(Number) });
      expect((await row(mine.findingId)).title).toBe("Orders of others");
    });
  });

  it("doesn't use the permission to edit the report where AI is turned off", async () => {
    const recon = await session("recon", ["findings", "report"]);
    const f = await prisma.finding.create({ data: { engagementId: shop, title: "Hers", severity: "high", state: "draft", createdById: "aisha", description: doc("Hers.") } });
    for (const off of [{ aiExcluded: true }, { aiExcluded: false, label: "secret" }]) {
      await prisma.engagement.update({ where: { id: shop }, data: off });
      await prisma.orgSettings.upsert({ where: { id: "org" }, create: { id: "org", aiBlockedLabels: ["secret"] }, update: {} });
      await expect(change(recon, f.id, { title: "Mine" })).rejects.toMatchObject(refused(403, "AI is turned off for this engagement"));
    }
    // A person's own API key needn't be AI.
    const key = await inName("own", ["report"]);
    key.actsFor!.aiBlockedLabels = null;
    expect(await change(key, f.id, { title: "By a script of hers" })).toMatchObject({ changed: ["title"] });
  });

  it("in somebody's name changes what came in with the same key, until it was in review", async () => {
    const key = await inName();
    const { findingId, state } = await submit(key);
    await log("created_finding", findingId, "key-of-aisha");
    expect(state).toBe("draft");
    expect(await change(key, findingId, { title: "Better", description: "Better" })).toMatchObject({ changed: ["title", "description"], audit: { actor: { id: "aisha" } } });
    expect((await versions(findingId)).at(-1)).toMatchObject({ kind: "agent", createdById: "aisha", via: "Claude Code" });
    expect((await agentChanges({ id: findingId })).get(findingId)).toMatchObject({ by: "Aisha Rahman", via: "Claude Code" });
    const other = await inName("another-key");
    await expect(change(other, findingId, { title: "Not mine" })).rejects.toMatchObject(refused(403));
    await log("submitted_finding", findingId, null);
    await expect(change(key, findingId, { title: "Again" })).rejects.toMatchObject(refused(403));
    // Its own words it can still correct, unless she edits them.
    expect(await change(key, findingId, { description: "Best" })).toMatchObject({ changed: ["description"] });
    await replaceFragment(`finding:${findingId}`, "description", doc("Hers.") as DocNode, "aisha");
    await expect(change(key, findingId, { description: "Mine" })).rejects.toMatchObject(refused(403));
    // What its person may no longer write, it doesn't either.
    await prisma.engagementMember.deleteMany({ where: { userId: "aisha" } });
    await expect(change(await inName(), findingId, { recommendation: "x" }, "0")).rejects.toMatchObject({ statusCode: expect.any(Number) });
  });

  describe("and whoever decides about it", () => {
    const decide = (id: string, seen: number) => prisma.$transaction((tx) => assertSeen(tx, id, seen));

    it("has read what was changed", async () => {
      const recon = await session("recon");
      const { findingId } = await submit(recon);
      await decide(findingId, 0);
      await change(recon, findingId, { title: "Better" });
      await expect(decide(findingId, 0)).rejects.toMatchObject({ statusCode: 409, data: { code: "changed", since: 1 } });
      const seen = (await agentChanges({ id: findingId })).get(findingId)!;
      await decide(findingId, seen.version);
      await change(recon, findingId, { title: "Best" });
      await expect(decide(findingId, seen.version)).rejects.toMatchObject({ statusCode: 409, data: { code: "changed", since: seen.version } });
      // A plugin can't accept it for them.
      expect(await acceptFinding(await row(findingId), "aisha")).toBeNull();
      expect((await row(findingId)).state).toBe("triage");
    });
  });

  describe("a report in the inbox", () => {
    const report = async (agent: Agent, more: object = {}) => reportToInbox(agent, agentReportSchema.parse({ title: "Open bucket", description: "Anybody can list it.", hint: "On the slide", fingerprint: "bucket", ...more }));
    const correct = (agent: Agent, id: string, sent: object, revision = "0") => updateInboxReport(agent, id, agentReportUpdateSchema.parse({ revision, ...sent }));

    it("is its own to correct while it waits", async () => {
      const recon = await session("recon");
      const { reportId } = await report(recon);
      expect(await report(recon, { description: "Better" })).toMatchObject({ reportId, merged: true, message: expect.stringContaining("Use update_inbox_report") });
      expect(await correct(recon, reportId, { description: "Anybody can **read** it.", severity: "critical" })).toMatchObject({ revision: "1", changed: ["severity", "description"], audit: { action: "edited_inbox_report" } });
      await expect(correct(recon, reportId, { title: "Old" })).rejects.toMatchObject({ statusCode: 409, data: { code: "changed", now: { revision: "1", description: "Anybody can **read** it." } } });
      const [seen] = await listReportsOf(recon);
      expect(seen).toMatchObject({ canUpdate: true, revision: "1" });
      expect(await prisma.inboxItem.findUnique({ where: { id: reportId } })).toMatchObject({ severity: "critical", original: { title: "Open bucket", hint: "On the slide" } });
      await expect(correct(await session("fuzz"), reportId, { title: "Mine" }, "1")).rejects.toMatchObject(refused(404));
      // Whoever sorts it has read what it says now.
      const sort = (seen: number) => prisma.$transaction((tx) => decideInboxItem(tx, reportId, seen, { state: "dismissed", decidedById: "aisha", reason: "A test server" }));
      await expect(sort(0)).rejects.toMatchObject({ statusCode: 409, data: { code: "changed" } });
      await sort(1);
      await expect(correct(recon, reportId, { title: "Late" }, "1")).rejects.toMatchObject(refused(409, "dismissed, so it can't be changed: A test server"));
    });

    it("doesn't tell which systems exist", async () => {
      await prisma.system.create({ data: { key: "BANK", name: "Bank" } });
      const recon = await session("recon");
      const { reportId } = await report(recon);
      const answers = [await correct(recon, reportId, { system: "BANK" }), await correct(recon, reportId, { system: "NOPE" }, "1")];
      expect(answers.map((a) => a.changed)).toEqual([["system"], ["system"]]);
      expect(answers[0]!.message).toBe(answers[1]!.message);
    });
  });
});
