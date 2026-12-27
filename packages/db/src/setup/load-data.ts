// Fills a throwaway copy with as much as a busy team has after some years, to find out
// what gets slow. It needs the example data, whose texts it uses again under other names.
//
//   pnpm db:seed
//   LOAD_TEST=throwaway pnpm --filter @flawtrail/db exec tsx src/setup/load-data.ts [engagements=300] [findings in each=20]
//
// The pictures come after it, through the app: apps/web/e2e/load/run.ts
import { randomUUID } from "node:crypto";
import { composeReport, defaultReportSections, type DocNode } from "@flawtrail/core";
import { getPrisma } from "../client";
import type { Prisma } from "../generated/client";
import { loadReportSource } from "../report";
import { loadEnv, run } from "./cli";
import { SetupError } from "./error";

loadEnv();
const prisma = getPrisma();
const DAY = 86_400_000;
const [engagements = 300, findingsEach = 20] = process.argv.slice(2).map(Number);

/** The same data every time, so that two measurements can be compared. */
let seed = 20_261_227;
const random = () => ((seed = (seed * 48_271) % 2_147_483_647) - 1) / 2_147_483_646;
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
const id = () => `load${randomUUID().replaceAll("-", "")}`;
const ago = (days: number) => new Date(Date.now() - days * DAY);

const FIRST = ["Kelpie", "Brinefox", "Mossgate", "Fernlight", "Alder", "Quill", "Harbour", "Tern", "Cinder", "Lumen", "Otter", "Rowan"];
const SECOND = ["Pay", "Portal", "Ledger", "Mobile", "Gateway", "Bookings", "Claims", "Identity", "Warehouse", "Metering"];
const TOOLS = ["nmap", "ffuf", "burp", "sqlmap", "curl", "nuclei"];
const STATES = ["triage", "draft", "in_review", "changes_requested", "ready", "ready", "ready"];
const STATUSES = ["open", "open", "in_progress", "ready_for_retest", "resolved", "resolved", "risk_accepted", "false_positive"];

/** In parts: a statement can only have so many values. */
async function add<T>(rows: T[], save: (part: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < rows.length; i += 1000) await save(rows.slice(i, i + 1000));
}

await run(prisma, async () => {
  if (process.env.LOAD_TEST !== "throwaway") throw new SetupError("This fills the database with thousands of made-up findings. Set LOAD_TEST=throwaway when it is a copy to throw away.");
  const texts = await prisma.finding.findMany({ where: { engagement: { code: { not: { startsWith: "LOAD-" } } }, number: { not: null }, description: { not: { equals: null as never } } }, include: { evidence: true } });
  const people = await prisma.user.findMany({ where: { kind: "human", role: { key: { in: ["admin", "security_lead", "pentester"] } } }, select: { id: true, name: true } });
  if (!texts.length || !people.length) throw new SetupError("Run pnpm db:seed first: the texts come from the example data.");

  const systems = FIRST.flatMap((a) => SECOND.map((b) => ({ id: id(), key: `L${a.slice(0, 3)}${b.slice(0, 3)}`.toUpperCase(), name: `${a} ${b}`, description: `${b} of ${a}.`, criticality: pick(["critical", "high", "medium", "low"]), url: `https://${b.toLowerCase()}.${a.toLowerCase()}.example`, createdAt: ago(1500) })));
  await prisma.system.createMany({ data: systems });

  const made: Prisma.EngagementCreateManyInput[] = [];
  const members: Prisma.EngagementMemberCreateManyInput[] = [];
  const links: Prisma.EngagementSystemCreateManyInput[] = [];
  const sections: Prisma.ReportSectionCreateManyInput[] = [];
  const findings: Prisma.FindingCreateManyInput[] = [];
  const versions: Prisma.FindingVersionCreateManyInput[] = [];
  const evidence: Prisma.EvidenceCreateManyInput[] = [];
  const threads: Prisma.CommentThreadCreateManyInput[] = [];
  const comments: Prisma.CommentCreateManyInput[] = [];
  const entries: Prisma.LogEntryCreateManyInput[] = [];
  const events: Prisma.ActivityEventCreateManyInput[] = [];
  const delivered: { id: string; at: Date; by: string }[] = [];

  for (let n = 1; n <= engagements; n++) {
    const e = id();
    const started = Math.round(((engagements - n) / engagements) * 1400) + 5;
    // The newest are still being worked on.
    const status = started > 60 ? pick(["delivered", "closed", "closed"]) : pick(["active", "reporting", "delivered", "planned"]);
    const out = status === "delivered" || status === "closed" ? ago(Math.max(started - 20, 0)) : null;
    const uses = [pick(systems), pick(systems)].filter((s, i, all) => all.indexOf(s) === i);
    const team = [pick(people), pick(people)].filter((p, i, all) => all.indexOf(p) === i);
    const title = `${uses[0]!.name}, test ${n}`;
    made.push({ id: e, code: `LOAD-${String(n).padStart(4, "0")}`, title, type: pick(["web_app", "api", "mobile_app", "external_network", "internal_network", "cloud"]), status, summary: `What was agreed for ${title}.`, startDate: ago(started), endDate: ago(started - 14), findingSeq: findingsEach + 1, deliveredAt: out, closedAt: status === "closed" ? out : null, createdById: team[0]!.id, createdAt: ago(started + 10) });
    members.push(...team.map((p, i) => ({ engagementId: e, userId: p.id, role: i ? "tester" : "lead" })));
    links.push(...uses.map((s) => ({ engagementId: e, systemId: s.id })));
    sections.push(...defaultReportSections().map((s, order) => ({ engagementId: e, title: s.title, content: s.content as object, order, updatedAt: ago(started) })));
    if (out) delivered.push({ id: e, at: out, by: team[0]!.id });
    for (let i = 1; i <= findingsEach; i++) {
      const from = pick(texts);
      const f = id();
      const system = pick(uses);
      const state = out ? "ready" : pick(STATES);
      const fixed = out ? pick(STATUSES) : null;
      const at = ago(started - random() * 14);
      const by = pick(team).id;
      const severity = pick(["critical", "high", "medium", "medium", "low", "low", "info"]);
      const number = state === "triage" ? null : i;
      const parts = { description: from.description as object, impact: (from.impact ?? undefined) as object | undefined, steps: (from.steps ?? undefined) as object | undefined, recommendation: (from.recommendation ?? undefined) as object | undefined };
      const name = `${from.title} (${system.name} ${i})`;
      findings.push({ id: f, engagementId: e, number, systemId: system.id, title: name, severity, cvssVector: from.cvssVector, cvssScore: from.cvssScore, cwe: from.cwe, owasp: from.owasp, affected: [`${system.url}/v1/items/${i}`], ...parts, references: from.references, tags: from.tags, plainText: from.plainText, state, createdById: by, assigneeId: by, lastEditedById: by, lastEditedAt: at, releasedAt: out, releasedById: out ? team[0]!.id : null, status: fixed, dueAt: out ? new Date(out.getTime() + 90 * DAY) : null, resolvedAt: fixed === "resolved" ? out : null, statusChangedAt: out, createdAt: at });
      versions.push(...[1, 2].map((v) => ({ findingId: f, number: v, kind: "auto", snapshot: { title: name, severity, affected: [], ...parts } as object, createdById: by, createdAt: at })));
      evidence.push(...from.evidence.map((x) => ({ findingId: f, kind: x.kind, caption: x.caption, request: x.request, response: x.response, body: x.body, internal: x.internal, order: x.order, createdById: by, createdAt: at })));
      if (i % 3 === 0) {
        const t = id();
        threads.push({ id: t, engagementId: e, findingId: f, visibility: pick(["internal", "shared"]), resolved: random() < 0.6, createdById: by, createdAt: at });
        for (let c = 0; c < 4; c++) comments.push({ threadId: t, authorId: pick(team).id, body: pick(["Can you try it with another account too?", "Still there in the build of today.", "The picture shows it, thanks.", "I would call this high: it needs no sign-in."]), createdAt: new Date(at.getTime() + c * 3_600_000) });
      }
      const about = { entityType: "finding", entityId: f, engagementId: e, findingId: f, systemId: system.id, metadata: { title: name, number, severity } };
      for (const [k, action] of ["created_finding", "submitted_finding", "approved_finding", ...(out ? ["released_finding", "changed_remediation"] : [])].entries()) events.push({ actorId: by, action, ...about, createdAt: new Date(at.getTime() + k * 7_200_000) });
    }
    for (let i = 0; i < 60; i++) {
      const who = pick(team);
      const tool = pick(TOOLS);
      entries.push({ engagementId: e, authorId: who.id, who: who.name, startedAt: ago(started - random() * 14), tool, command: `${tool} --target ${uses[0]!.url} --list words-${i}.txt`, source: "10.20.4.17", target: uses[0]!.url, output: `${i} answers looked at\n`.repeat(12), tags: [] });
    }
  }
  await add(made, (data) => prisma.engagement.createMany({ data }));
  await add(members, (data) => prisma.engagementMember.createMany({ data }));
  await add(links, (data) => prisma.engagementSystem.createMany({ data }));
  await add(sections, (data) => prisma.reportSection.createMany({ data }));
  await add(findings, (data) => prisma.finding.createMany({ data }));
  await add(versions, (data) => prisma.findingVersion.createMany({ data }));
  await add(evidence, (data) => prisma.evidence.createMany({ data }));
  await add(threads, (data) => prisma.commentThread.createMany({ data }));
  await add(comments, (data) => prisma.comment.createMany({ data }));
  await add(entries, (data) => prisma.logEntry.createMany({ data }));
  await add(events, (data) => prisma.activityEvent.createMany({ data }));

  // The delivered reports as they went out, each with everything in it.
  for (const d of delivered) {
    const source = (await loadReportSource(prisma, d.id, { final: true, date: d.at }))!;
    await prisma.reportVersion.create({ data: { engagementId: d.id, number: 1, versionLabel: "1.0", content: composeReport(source.sections, source.data) as DocNode as object, data: source.data as object, meta: source.meta as object, components: [], createdById: d.by, createdAt: d.at } });
  }
  console.log(`Added ${made.length} engagements, ${findings.length} findings, ${evidence.length} pieces of evidence, ${comments.length} comments, ${entries.length} log entries, ${events.length} activity events and ${delivered.length} delivered reports.`);
});
