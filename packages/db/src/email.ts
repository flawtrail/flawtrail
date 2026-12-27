import { DEADLINE_NEAR_DAYS, emailNeeds, isActivityAction, type ActivityAction, type AskMessage, type EmailKind, type EmailLook } from "@flawtrail/core";
import { contactsAt, fixersOf, letIn, ownersOf, VIEWER, viewerOf } from "./access";
import type { ActivityEvent, OrgSettings, Prisma, PrismaClient } from "./generated/client";
import { publicOrigin } from "./origin";
import { emailProblem } from "./smtp";

// Email about what waits for someone: who hears about an event. The web app and
// the worker, which both write activity, put a row per person in the Email table;
// the worker gathers a person's rows into one email and asks again then whether
// they may still see it (apps/worker/src/email.ts).

const DAY = 86_400_000;
const MINUTE = 60_000;
/** Counted from the first thing that waits, so a report with twenty findings is one email. */
const GATHER_MS = 2 * MINUTE;
/** How long to wait after each failed attempt: seven attempts over about 21 hours. */
export const EMAIL_PAUSES = [MINUTE, 5 * MINUTE, 30 * MINUTE, 2 * 60 * MINUTE, 6 * 60 * MINUTE, 12 * 60 * MINUTE];
const KEEP_MS = 30 * DAY;

const EVENTS: Partial<Record<ActivityAction, EmailKind>> = {
  released_finding: "released",
  assigned_finding: "assigned",
  requested_retest: "retest_request",
  retest_passed: "retest_result",
  retest_failed: "retest_result",
  submitted_finding: "review",
  requested_finding_changes: "changes",
  commented: "comment",
  opened_report_link: "link_opened",
  asked_for_test: "test_asked",
  changed_test_request: "test_asked",
  answered_back: "test_asked",
  asked_back: "test_answer",
  planned_test_request: "test_answer",
  declined_test_request: "test_answer",
  reported_finding: "inbox",
  backup_failed: "backup",
  backup_incomplete: "backup",
  announced_clean_up: "clean_up",
};

/** What an email needs to know of the installation. */
export function emailLook(org: Pick<OrgSettings, "appTitle" | "orgName" | "accentColor">): EmailLook {
  return { app: org.appTitle || process.env.NUXT_PUBLIC_APP_NAME || "Flawtrail", organisation: org.orgName, origin: publicOrigin() ?? "", accent: org.accentColor };
}

export const personSelect = { ...VIEWER, isActive: true, kind: true, emailOff: true } satisfies Prisma.UserSelect;
type Person = Prisma.UserGetPayload<{ select: typeof personSelect }>;

/** Whether this kind can reach them at all; what they turned off is a separate question. */
export const canGetEmail = (p: Omit<Person, "emailOff">, kind: EmailKind): boolean => p.isActive && p.kind === "human" && emailNeeds(kind).some((need) => viewerOf(p).permissions.includes(need));

const NOBODY: Prisma.UserWhereInput = { id: { in: [] } };
const person = (id: string | null): Prisma.UserWhereInput => (id ? { id } : NOBODY);
/** Who follows the fix: the system's owners, and the customer's own contacts. */
const followers = (systemId: string | null, customerId: string | null): Prisma.UserWhereInput => ({
  OR: [systemId ? ownersOf({ id: systemId }) : NOBODY, customerId ? contactsAt(customerId) : NOBODY],
});
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
/** Whoever was asked just now. The others on the same fix heard about it before. */
const justAsked = (metadata: unknown): Prisma.UserWhereInput => {
  const m = (metadata ?? {}) as { people?: unknown; groups?: unknown };
  return { OR: [{ id: { in: ids(m.people) } }, { groups: { some: { groupId: { in: ids(m.groups) } } } }] };
};
const onTeam = (engagementId: string, roles: string[]): Prisma.UserWhereInput => ({ memberships: { some: { engagementId, role: { in: roles } } } });
/** They may do it everywhere, so they are asked when nobody on the engagement can. */
export const MANAGERS: Prisma.UserWhereInput = { role: { permissions: { hasEvery: ["engagements.manage", "engagements.view_all"] } } };

type Event = Pick<ActivityEvent, "action" | "actorId" | "entityId" | "findingId" | "metadata">;

/**
 * Queue an activity event, just written, for the people it means something is
 * waiting for. Never throws: what happened has already happened. One small query
 * when email is off.
 */
export async function queueEmails(prisma: PrismaClient, event: Event): Promise<void> {
  try {
    const kind = isActivityAction(event.action) ? EVENTS[event.action] : undefined;
    if (!kind) return;
    const org = await prisma.orgSettings.findUnique({ where: { id: "org" }, select: { emailEnabled: true } });
    if (!org?.emailEnabled) return;

    const about: About | null = kind === "backup" ? { who: {}, row: {} } : kind === "inbox" ? await aboutReport(prisma, event) : kind === "link_opened" ? await aboutLink(prisma, event) : kind === "test_asked" || kind === "test_answer" ? await aboutAsk(prisma, kind, event) : kind === "clean_up" ? await aboutCleanUp(prisma, event) : await aboutFinding(prisma, kind, event);
    if (!about) return;
    const able = async (who: Prisma.UserWhereInput) => {
      const people = await prisma.user.findMany({
        where: { AND: [who, { isActive: true, kind: "human", role: { permissions: { hasSome: emailNeeds(kind) } } }, ...(event.actorId ? [{ id: { not: event.actorId } }] : [])] },
        select: personSelect,
      });
      return people.filter((p) => canGetEmail(p, kind) && (about.customerId === undefined || letIn(viewerOf(p), about.customerId)));
    };
    let people = await able(about.who);
    if (!people.length && about.otherwise) people = await able(about.otherwise);
    const data = people.filter((p) => !p.emailOff.includes(kind)).map((p) => ({ userId: p.id, kind, ...about.row }));
    if (data.length) await prisma.email.createMany({ data });
  } catch (e) {
    console.error("[email] could not queue", event.action, e);
  }
}

interface About {
  who: Prisma.UserWhereInput;
  otherwise?: Prisma.UserWhereInput;
  /** Whose it is (null: the organisation's own). Whoever isn't let in there hears nothing. */
  customerId?: string | null;
  row: { findingId?: string; engagementId?: string; data?: Record<string, string> };
}

/** An agent that reports the same thing again adds to a report that was already told about. */
async function aboutReport(prisma: PrismaClient, event: Event): Promise<About | null> {
  if (!event.entityId || (event.metadata as { merged?: boolean } | null)?.merged) return null;
  const item = await prisma.inboxItem.findUnique({ where: { id: event.entityId }, select: { system: { select: { customerId: true } } } });
  return { who: {}, customerId: item?.system?.customerId ?? null, row: { data: { item: event.entityId } } };
}

/** Whoever made a link hears once that it was used. */
async function aboutLink(prisma: PrismaClient, event: Event): Promise<About | null> {
  const { link: id, first } = (event.metadata ?? {}) as { link?: string; first?: boolean };
  if (!id || !first) return null;
  const link = await prisma.reportLink.findUnique({ where: { id }, select: { createdById: true, version: { select: { engagementId: true, engagement: { select: { customerId: true } } } } } });
  if (!link) return null;
  const { engagementId, engagement } = link.version;
  return { who: person(link.createdById), customerId: engagement.customerId, row: { engagementId, data: { link: id } } };
}

/** A test somebody asks for. The team hears what was asked, whoever asked what became of it. The answer to a question is for the one who had it. */
async function aboutAsk(prisma: PrismaClient, kind: EmailKind, event: Event): Promise<About | null> {
  const r = event.entityId ? await prisma.testRequest.findUnique({ where: { id: event.entityId }, select: { id: true, state: true, customerId: true, askedById: true, contactId: true, messages: true } }) : null;
  if (!r) return null;
  const about = { customerId: r.customerId, row: { data: { ask: r.id, state: r.state } } };
  if (kind === "test_answer") return { ...about, who: event.action === "planned_test_request" ? { id: { in: ids([r.askedById, r.contactId]) } } : person(r.askedById) };
  const asker = event.action === "answered_back" ? (r.messages as unknown as AskMessage[]).findLast((m) => m.from === "team")?.userId : null;
  return asker ? { ...about, who: person(asker), otherwise: {} } : { ...about, who: {} };
}

/** The lead, and the administrators: they set the time, and can keep an engagement longer. */
async function aboutCleanUp(prisma: PrismaClient, event: Event): Promise<About | null> {
  const e = event.entityId ? await prisma.engagement.findUnique({ where: { id: event.entityId }, select: { id: true, customerId: true } }) : null;
  if (!e) return null;
  return { who: { OR: [onTeam(e.id, ["lead"]), { role: { permissions: { has: "settings.manage" } } }] }, customerId: e.customerId, row: { engagementId: e.id } };
}

async function aboutFinding(prisma: PrismaClient, kind: EmailKind, event: Event): Promise<About | null> {
  if (!event.findingId) return null;
  const f = await prisma.finding.findUnique({ where: { id: event.findingId }, select: { id: true, engagementId: true, systemId: true, createdById: true, assigneeId: true, engagement: { select: { customerId: true } } } });
  if (!f) return null;
  const row = { findingId: f.id, engagementId: f.engagementId };
  const { customerId } = f.engagement;
  switch (kind) {
    case "released":
      return { who: followers(f.systemId, customerId), customerId, row };
    case "assigned":
      return { who: justAsked(event.metadata), customerId, row };
    case "retest_result":
      return { who: { OR: [followers(f.systemId, customerId), fixersOf({ id: f.id })] }, customerId, row };
    case "retest_request":
      return { who: onTeam(f.engagementId, ["lead", "tester"]), otherwise: MANAGERS, customerId, row };
    case "review":
      return { who: onTeam(f.engagementId, ["lead", "reviewer"]), otherwise: MANAGERS, customerId, row };
    case "changes":
      return { who: person(f.assigneeId ?? f.createdById), customerId, row };
    case "comment": {
      const id = (event.metadata as { thread?: string } | null)?.thread;
      const thread = id ? await prisma.commentThread.findUnique({ where: { id }, select: { visibility: true } }) : null;
      if (!thread) return null;
      const internal = thread.visibility !== "shared";
      // What was internal once was written by the team, and may still be answered there.
      const tookPart = { comments: { some: { thread: { findingId: f.id }, ...(internal ? { OR: [{ thread: { visibility: { not: "shared" } } }, { sharedAt: { not: null } }] } : {}) } } };
      const fixers = internal ? [] : (await prisma.user.findMany({ where: fixersOf({ id: f.id }), select: personSelect })).filter((p) => worksOnIt(p, customerId));
      const fixes = fixers.length ? { id: { in: fixers.map((p) => p.id) } } : followers(f.systemId, customerId);
      return { who: { OR: [person(f.assigneeId ?? f.createdById), tookPart, ...(internal ? [] : [fixes])] }, customerId, row: { ...row, data: { thread: id! } } };
    }
    default:
      return null;
  }
}

/** Somebody whose fix it can be. When none of those who were asked can work on it any more, it is the owners' again. */
const worksOnIt = (p: Person, customerId: string | null) => canGetEmail(p, "deadline") && letIn(viewerOf(p), customerId);

const personOf = { select: { user: { select: personSelect } } } as const;
const groupOf = { select: { group: { select: { members: personOf } } } } as const;
/** Everybody who is on something, each of them once: by name, or in a group. */
const everybody = (people: { user: Person }[], groups: { group: { members: { user: Person }[] } }[]): Person[] => [
  ...new Map([...people, ...groups.flatMap((g) => g.group.members)].map(({ user }) => [user.id, user])).values(),
];

/**
 * Deadlines come without an event. Whoever fixes the finding hears about each one
 * twice at most: a week before, and when it has passed. A finding released today
 * was in today's email about new findings.
 */
export async function queueDeadlines(prisma: PrismaClient, now = new Date()): Promise<number> {
  const org = await prisma.orgSettings.findUnique({ where: { id: "org" } });
  if (!org?.emailEnabled || emailProblem(org)) return 0;
  const findings = await prisma.finding.findMany({
    where: { status: { in: ["open", "in_progress"] }, dueAt: { lte: new Date(now.getTime() + DEADLINE_NEAR_DAYS * DAY) }, releasedAt: { lt: new Date(now.getTime() - DAY) } },
    select: { id: true, engagementId: true, dueAt: true, fixers: personOf, fixerGroups: groupOf, system: { select: { owners: personOf, ownerGroups: groupOf } }, engagement: { select: { customerId: true } } },
  });
  const customers = [...new Set(findings.flatMap((f) => f.engagement.customerId ?? []))];
  const contacts = customers.length ? await prisma.user.findMany({ where: { OR: customers.map(contactsAt) }, select: personSelect }) : [];
  const rows = findings.flatMap((f) => {
    const late = f.dueAt! < now;
    const due = f.dueAt!.toISOString();
    const { customerId } = f.engagement;
    const fixers = everybody(f.fixers, f.fixerGroups).filter((p) => worksOnIt(p, customerId));
    const owners = everybody([...(f.system?.owners ?? []), ...contacts.filter((p) => p.customerId === customerId).map((user) => ({ user }))], f.system?.ownerGroups ?? []);
    return (fixers.length ? fixers : owners.filter((p) => worksOnIt(p, customerId)))
      .filter((p) => !p.emailOff.includes("deadline"))
      .map((p) => ({ userId: p.id, kind: "deadline", findingId: f.id, engagementId: f.engagementId, data: { due, late }, key: `deadline:${late ? "late" : "near"}:${f.id}:${due}:${p.id}` }));
  });
  if (!rows.length) return 0;
  const known = new Set((await prisma.email.findMany({ where: { kind: "deadline", findingId: { in: findings.map((f) => f.id) } }, select: { key: true } })).map((e) => e.key));
  const { count } = await prisma.email.createMany({ data: rows.filter((r) => !known.has(r.key)), skipDuplicates: true });
  return count;
}

/**
 * One job per person whose first waiting row is old enough. The job keeps its
 * id, so a person never has two and nothing is sent twice at the same time;
 * what comes in while it waits to try again joins it.
 */
export async function queueEmailJobs(prisma: PrismaClient, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - GATHER_MS);
  return prisma.$executeRaw`
    INSERT INTO "Job" (id, type, payload, "maxAttempts", "runAfter", "createdAt")
    SELECT 'email:' || "userId", 'email', jsonb_build_object('userId', "userId"), ${EMAIL_PAUSES.length + 1}, ${now}, ${now}
    FROM "Email" WHERE status = 'queued' GROUP BY "userId" HAVING min("createdAt") <= ${cutoff}
    ON CONFLICT (id) DO UPDATE
      SET status = 'queued', attempts = 0, "runAfter" = EXCLUDED."runAfter", "createdAt" = EXCLUDED."createdAt", error = NULL, "finishedAt" = NULL
      WHERE "Job".status IN ('done', 'failed')`;
}

/** Try what waits after a failure again now, because the settings changed. */
export async function retryEmails(prisma: PrismaClient): Promise<void> {
  await prisma.job.updateMany({ where: { type: "email", status: "queued" }, data: { runAfter: new Date() } });
}

/**
 * Closes what a worker was sending when it died: nobody knows whether it arrived,
 * so it isn't sent again. Then drops old rows, except those that remember that a
 * deadline which still counts, or a system to test again, has been told about.
 */
export async function tidyEmails(prisma: PrismaClient): Promise<void> {
  const before = new Date(Date.now() - KEEP_MS);
  await prisma.$executeRaw`
    UPDATE "Email" e SET status = 'failed', error = 'The worker stopped while sending this. It may have arrived.'
    WHERE e.status = 'sending' AND NOT EXISTS (SELECT 1 FROM "Job" j WHERE j.id = 'email:' || e."userId" AND j.status = 'running')`;
  await prisma.$executeRaw`
    DELETE FROM "Email" e WHERE e.status IN ('sent', 'failed', 'skipped') AND e."createdAt" < ${before}
      AND NOT (e.key IS NOT NULL AND EXISTS (
        SELECT 1 FROM "Finding" f WHERE f.id = e."findingId" AND f."dueAt" IS NOT NULL AND f.status NOT IN ('resolved', 'false_positive')
      ))
      AND NOT (e.key IS NOT NULL AND e.kind = 'test_due' AND EXISTS (SELECT 1 FROM "Engagement" x WHERE x.id = e."engagementId"))`;
  await prisma.job.deleteMany({ where: { type: "email", status: { in: ["done", "failed"] }, finishedAt: { lt: before } } });
}
