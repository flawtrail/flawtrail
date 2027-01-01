import { randomBytes } from "node:crypto";
import { addAll, dayOf, type Db, there } from "@flawtrail/db";
import { encryptSecret, storeAsset } from "@flawtrail/db";

// A delivered engagement with something in every table that can hold something of one, and in
// every column of it. Another engagement points at it from outside.

const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex");
export const picture = (bytes = 500) => Buffer.concat([PNG, randomBytes(bytes)]);
const pdf = () => Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(3000)]);
/** Whatever could go wrong on the way through a text format. */
export const ODD = "\\N \\. a\tb\nc\r\n\\\\n \"quoted\", {a} '; DROP TABLE x æøå 漢字 🧨 \u0001\u007f NULL";
const at = (day: number) => new Date(Date.UTC(2026, 2, day, 9, 30, 15, 123));

export async function people(p: Db) {
  const role = await p.Role.create({ key: "admin", name: "Admin", permissions: ["engagements.view_all", "engagements.manage", "engagements.lock", "findings.write", "reports.deliver"] });
  const user = (name: string) => p.User.create({ email: `${name.toLowerCase()}@fjord.example`, name, roleId: role.id });
  const [kari, ola, siri, agent] = [await user("Kari"), await user("Ola"), await user("Siri"), await user("Agent")];
  const customer = await p.Customer.create({ key: "NORD", name: "Nordlys Energi" });
  const system = await p.System.create({ key: "PORTAL", name: "Customer portal", customerId: customer.id });
  const group = await p.Group.create({ name: "Portal team", customerId: customer.id });
  const plugin = await p.Plugin.create({ id: "tracker", events: [], accountId: agent.id, hookToken: "t" });
  const template = await p.FindingTemplate.create({ title: "Broken access control" });
  const checklist = await p.ChecklistTemplate.create({ name: "Web", items: [] });
  const theme = await p.Theme.create({ name: "Shore", draft: {} });
  const themeVersion = await p.ThemeVersion.create({ themeId: theme.id, number: 1, tokens: {} });
  return { role, kari, ola, siri, agent, customer, system, group, plugin, template, checklist, theme, themeVersion };
}
export type People = Awaited<ReturnType<typeof people>>;

export async function fullEngagement(p: Db, w: People, o: { code?: string; secret?: string } = {}) {
  const secret = o.secret ?? `findme-${randomBytes(8).toString("hex")}`;
  const text = `${secret} ${ODD}`;
  const doc = (say = text) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: say }] }] });
  const e = await p.Engagement.create({
    code: o.code ?? "NORD-26-001", title: "Portal test", type: "web_app", status: "delivered", summary: text, subtitle: text, versionLabel: "1.2", startDate: at(1), endDate: at(9), customerId: w.customer.id, themeId: w.theme.id, themeVersionId: w.themeVersion.id,
    fields: { ticket: text }, pdfProtected: true, reportYjs: randomBytes(300), letter: { note: text }, findingSeq: 4, deliveredAt: at(12), createdById: w.kari.id,
    members: (e) => e.create([{ userId: w.kari.id, role: "lead" }, { userId: w.ola.id, role: "tester" }]),
    systems: (e) => e.create({ systemId: w.system.id }),
  });
  const inText = await storeAsset(picture(), { kind: "image", originalName: "inline.png", userId: w.kari.id, engagementId: e.id });
  const shots = [await storeAsset(picture(), { kind: "evidence", originalName: `${secret}.png`, userId: w.kari.id }), await storeAsset(picture(3_500_000), { kind: "evidence", originalName: "b.png", userId: w.ola.id })];
  // On the finding when it was delivered, and replaced since: only the report still has it.
  const replaced = await storeAsset(picture(), { kind: "evidence", originalName: "old.png", userId: w.ola.id });
  const report = await storeAsset(pdf(), { kind: "pdf", originalName: "report.pdf", userId: w.kari.id, engagementId: e.id });
  await p.PdfPassword.create({ engagementId: e.id, password: encryptSecret(secret) });
  await p.ScopeItem.create({ engagementId: e.id, kind: "url", value: `https://portal.example/${secret}`, notes: text, systemId: w.system.id });
  await p.ScopeItem.create({ engagementId: e.id, kind: "domain", value: `${secret}.example`, pluginId: w.plugin.id });
  await p.ReportSection.create({
    engagementId: e.id, title: secret, content: { type: "doc", content: [{ type: "image", attrs: { src: `/api/assets/${inText.id}` } }] },
    versions: (r) => r.create([{ number: 1, kind: "before", title: secret, content: doc() }, { number: 2, kind: "agent", title: secret, content: doc(), createdById: w.agent.id, via: secret, readAt: at(12) }]),
  });
  const batch = await p.ImportBatch.create({ engagementId: e.id, tool: "zap", fileName: `${secret}.xml`, stats: { found: 3 }, createdById: w.ola.id });

  const base = { engagementId: e.id, systemId: w.system.id, description: doc(), impact: doc(), steps: doc(), recommendation: doc(), affected: [`https://portal.example/${secret}`, ODD], references: ["https://owasp.example"], tags: ["idor"], plainText: text, createdById: w.kari.id };
  const first = await p.Finding.create({
    ...base, number: 1, title: `${secret} in invoices`, severity: "high", cvssVector: "CVSS:4.0/AV:N", cvssScore: 8.7, cwe: "639", owasp: "A01", fields: { a: text }, yjsState: randomBytes(300), state: "ready", source: "template", sourceDetail: text, fingerprint: secret, todos: 1,
    templateId: w.template.id, assigneeId: w.ola.id, lastEditedById: w.ola.id, releasedAt: at(12), releasedById: w.kari.id, status: "resolved", dueAt: at(30), ticket: `https://tickets.example/${secret}`, riskReason: text, riskUntil: at(31), riskAcceptedById: w.siri.id, resolvedAt: at(20), statusChangedAt: at(20),
    fixers: (f) => f.create({ userId: w.siri.id }), fixerGroups: (f) => f.create({ groupId: w.group.id }),
  });
  // Points at one that is written after it in the file as often as at one before.
  const second = await p.Finding.create({ ...base, number: 2, title: "Second", severity: "low", state: "ready", releasedAt: at(12), status: "false_positive", statusChangedAt: at(13), duplicateOfId: first.id });
  const third = await p.Finding.create({ ...base, number: null, title: "Third", state: "triage" });
  there(await p.Finding.where({ id: first.id }).updateFirst({ duplicateOfId: third.id }));

  await p.FindingVersion.create({ findingId: first.id, number: 1, kind: "release", snapshot: { title: secret }, createdById: w.kari.id });
  const retest = await p.Retest.create({ findingId: first.id, engagementId: e.id, requestedById: w.siri.id, requestNote: text, result: "passed", resultNote: text, testerId: w.ola.id, performedAt: at(20) });
  await p.Evidence.create({ findingId: first.id, retestId: retest.id, kind: "image", caption: text, assetId: shots[0]!.id, request: text, response: text, body: text, internal: true, createdById: w.kari.id, tokenId: "token" });
  await p.Evidence.create({ findingId: second.id, kind: "image", assetId: shots[1]!.id });
  const item = await p.InboxItem.create({ title: secret, description: doc(), impact: doc(), steps: doc(), recommendation: doc(), hint: text, source: "agent", fingerprint: secret, reporterId: w.agent.id, state: "accepted", decidedById: w.kari.id, decidedAt: at(3), findingId: first.id, systemId: w.system.id, original: { title: secret, description: doc() }, changedAt: at(2) });
  await p.InboxEvidence.create({ itemId: item.id, kind: "text", body: text, assetId: shots[0]!.id });
  const path = await p.AttackPath.create({ engagementId: e.id, title: secret, outcome: text, fingerprint: secret, createdById: w.agent.id });
  await p.AttackStep.create({ pathId: path.id, findingId: first.id, title: secret, text });
  await p.LogEntry.create({ engagementId: e.id, authorId: w.agent.id, who: "Agent", tokenId: "token", key: "k", importId: "file", startedAt: at(2), endedAt: at(3), tool: "sqlmap", command: text, source: "203.0.113.4", target: `portal.example/${secret}`, account: secret, description: text, output: text, outcome: text, tags: [secret], findingId: first.id, editedAt: at(3), editedById: w.ola.id });
  const ask = await p.TestRequest.create({ engagementId: e.id, state: "planned", askedById: w.siri.id, customerId: w.customer.id, systemIds: [w.system.id], newSystems: [secret], kind: "web_app", place: "test", worries: text, readyFrom: dayOf(at(1)), neededBy: dayOf(at(20)), why: text, notOn: text, contactId: w.siri.id, answers: [{ id: "a", question: "Accounts", answer: text }], messages: [{ id: "m", from: "team", userId: w.kari.id, text, at: at(0).toISOString() }], reason: text, decidedById: w.kari.id, decidedAt: at(0), sentAt: at(0) });
  await addAll(p, "EngagementNote", [{ engagementId: e.id, authorId: w.ola.id, kind: "lead", body: text, findingId: second.id, doneAt: at(4), outcome: text }, { engagementId: e.id, authorId: w.ola.id, kind: "import", body: text, importId: batch.id }]);
  const list = await p.EngagementChecklist.create({ engagementId: e.id, templateId: w.checklist.id, name: "Web" });
  await p.ChecklistItem.create({ checklistId: list.id, title: "Access control", note: text, status: "fail", findingId: first.id, updatedById: w.ola.id });
  const thread = await p.CommentThread.create({ engagementId: e.id, findingId: first.id, field: "impact", quote: text, visibility: "shared", createdById: w.siri.id, outsideKey: "k" });
  const question = await p.Comment.create({ threadId: thread.id, authorId: w.siri.id, body: text, from: "Jira", outsideKey: "c1" });
  await p.Comment.create({ threadId: thread.id, authorId: w.kari.id, body: text, answersId: question.id, editedAt: at(14) });
  await p.CommentThread.create({ engagementId: e.id, field: "summary", createdById: w.kari.id, comments: (c) => c.create({ authorId: w.kari.id, body: text }) });
  const version = await p.ReportVersion.create({ engagementId: e.id, number: 1, versionLabel: "1.2", note: text, content: doc(), data: { findings: [{ title: secret, evidence: [{ assetId: replaced.id }] }], activity: { entries: [{ command: secret }], more: 0 } }, meta: { title: secret }, components: [], themeVersionId: w.themeVersion.id, pdfAssetId: report.id, createdById: w.kari.id });
  await p.ReportLink.create({ versionId: version.id, tokenHash: secret, passwordHash: "x", recipient: "Ingrid", expiresAt: at(31) });
  await p.Email.create({ userId: w.siri.id, kind: "deadline", findingId: first.id, engagementId: e.id, data: { late: true }, key: `deadline:${first.id}`, status: "sent", sentAt: at(21) });
  await p.PluginStore.create({ pluginId: w.plugin.id, scope: `finding:${first.id}`, key: "ticket", value: { key: secret }, findingId: first.id });
  await p.PluginStore.create({ pluginId: w.plugin.id, scope: `engagement:${e.id}`, key: "page", value: text, engagementId: e.id });
  // An asset of the customer. It stays, and what ties it to this engagement goes.
  const source = await p.InventorySource.create({ kind: "manual", key: `by-hand:${e.id}`, name: "Entered by hand" });
  const run = await p.InventoryRun.create({ sourceId: source.id, customerId: w.customer.id });
  const space = await p.InventorySpace.create({ key: `${w.customer.id}:${e.id}`, name: "Office", customerId: w.customer.id });
  const asset = await p.InventoryAsset.create({ type: "ip", key: "10.42.16.24", name: "10.42.16.24", spaceId: space.id, customerId: w.customer.id });
  const service = await p.InventoryService.create({ assetId: asset.id, port: 443, name: "https", firstSeenAt: at(1), lastSeenAt: at(2) });
  const endpoint = await p.InventoryEndpoint.create({ serviceId: service.id, host: "portal.example", firstSeenAt: at(1), lastSeenAt: at(2) });
  await p.InventoryFinding.create({ findingId: first.id, assetId: asset.id, serviceId: service.id, endpointId: endpoint.id, observationId: "seen", key: `${first.id}:${asset.id}`, createdById: w.ola.id });
  await p.InventorySnapshot.create({ engagementId: e.id, target: `url ${secret}`, assetId: asset.id, assetName: secret, revision: 3, field: "environment", value: { text }, text, sourceName: "Entered by hand", observedAt: at(2), kind: "written", declined: { text }, approvedById: w.ola.id });
  await p.InventoryProposal.create({ sourceId: source.id, runId: run.id, customerId: w.customer.id, spaceId: space.id, assetId: asset.id, kind: "value", what: "environment", current: { text }, suggested: { text }, reason: "conflict", key: secret, state: "accepted", findingId: first.id, engagementId: e.id, observedAt: at(3), decidedAt: at(4), decidedById: w.kari.id });
  const board = { pluginId: w.plugin.id, author: w.kari.name };
  await p.PluginDocument.create({ ...board, customerId: w.customer.id, title: "Customer diagram", content: {} });
  for (const owner of [{ engagementId: e.id }, { findingId: first.id }]) {
    const drawing = await p.PluginDocument.create({ ...board, ...owner, title: text, content: { text }, preview: secret, revision: 2 });
    await p.PluginDocumentRevision.create({ documentId: drawing.id, author: board.author, title: secret, content: { secret }, revision: 1 });
  }
  await p.PluginRequest.create({ pluginId: w.plugin.id, tool: "search", input: { q: text }, askedById: w.agent.id, engagementId: e.id, findingId: first.id, answer: text, decidedById: w.kari.id, decidedAt: at(15), state: "done" });
  await p.ActivityEvent.create({ actorId: w.kari.id, action: "created_finding", entityType: "finding", entityId: first.id, engagementId: e.id, findingId: first.id, systemId: w.system.id, metadata: { title: secret, number: 1 }, ip: "192.0.2.7" });
  await p.ActivityEvent.create({ actorId: w.agent.id, action: "reported_finding", entityType: "inbox", entityId: item.id, metadata: { title: secret } });
  await p.ActivityEvent.create({ actorId: w.siri.id, action: "asked_for_test", entityType: "test_request", entityId: ask.id, metadata: { name: secret } });
  await p.Job.create({ type: "pdf", status: "done", payload: { engagementId: e.id }, result: { assetId: report.id } });
  await p.Job.create({ type: "plugin", payload: { pluginId: w.plugin.id, input: { findingId: first.id, engagementId: null } } });

  return { ...e, secret, first, second, third, item, inText, shots, replaced, report, version };
}
export type Full = Awaited<ReturnType<typeof fullEngagement>>;

/** What points at it from outside, and what only looks like it belongs to it. */
export async function neighbour(p: Db, w: People, of: Full) {
  const e = await p.Engagement.create({ code: "NORD-26-002", title: "Retest", type: "retest", status: "active", members: (e) => e.create({ userId: w.kari.id, role: "lead" }) });
  const finding = await p.Finding.create({ engagementId: e.id, number: 1, title: "Same again", duplicateOfId: of.second.id });
  // The very same screenshot, by the same person.
  await p.Evidence.create({ findingId: finding.id, kind: "image", assetId: of.shots[1]!.id });
  // A picture that somebody copied along with the text.
  await p.ReportSection.create({ engagementId: e.id, title: "About", content: { type: "image", src: `/api/assets/${of.inText.id}` } });
  const other = await p.Finding.create({ engagementId: e.id, number: 2, title: "Checked in there" });
  await p.Retest.create({ findingId: other.id, engagementId: of.id });
  return { ...e, finding };
}
