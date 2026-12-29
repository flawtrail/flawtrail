import { DEADLINE_NEAR_DAYS, emailNeeds, isActivityAction, type ActivityAction, type AskMessage, type EmailKind, type EmailLook } from "@flawtrail/core";
import { and, or, type CollectionRowOf } from "@prisma/orm-postgres/orm-client";
import { contactsAt, fixersOf, letIn, ownersOf, VIEWER, viewerOf } from "./access";
import { db, type Db, type Row } from "./client";
import { publicOrigin } from "./origin";
import { addAll, always, anyOf, everything, has, hasAll, hasSome, nothing, type Where } from "./query";
import { emailProblem } from "./smtp";
import { sql } from "./sql";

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
export function emailLook(org: Pick<Row<"OrgSettings">, "appTitle" | "orgName" | "accentColor">): EmailLook {
  return { app: org.appTitle || process.env.NUXT_PUBLIC_APP_NAME || "Flawtrail", organisation: org.orgName, origin: publicOrigin() ?? "", accent: org.accentColor };
}

/** Somebody who could get an email: db.User.with(reader). */
export const reader = db.User.fragment((u) =>
  u.select(...VIEWER, "isActive", "kind", "emailOff").include("worksFor", (w) => w.select("customerId")).include("role", (r) => always(r.select("permissions"))),
);
type Person = CollectionRowOf<ReturnType<typeof reader>>;

/** Whether this kind can reach them at all; what they turned off is a separate question. */
export const canGetEmail = (p: Omit<Person, "emailOff">, kind: EmailKind): boolean => p.isActive && p.kind === "human" && emailNeeds(kind).some((need) => viewerOf(p).permissions.includes(need));

const person = (id: string | null): Where<"User"> => (id ? (u) => u.id.eq(id) : nothing);
/** Who follows the fix: the system's owners, and the customer's own contacts. */
const followers = (systemId: string | null, customerId: string | null): Where<"User"> =>
  anyOf(systemId ? ownersOf((s) => s.id.eq(systemId)) : nothing, customerId ? contactsAt(customerId) : nothing);
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
/** Whoever was asked just now. The others on the same fix heard about it before. */
const justAsked = (metadata: unknown): Where<"User"> => {
  const m = (metadata ?? {}) as { people?: unknown; groups?: unknown };
  return (u) => or(u.id.in(ids(m.people)), u.groups.some((g) => g.groupId.in(ids(m.groups))));
};
const onTeam = (engagementId: string, roles: string[]): Where<"User"> => (u) => u.memberships.some((m) => and(m.engagementId.eq(engagementId), m.role.in(roles)));
/** They may do it everywhere, so they are asked when nobody on the engagement can. */
export const MANAGERS: Where<"User"> = (u) => u.role.some((r) => hasAll(r.permissions, ["engagements.manage", "engagements.view_all"]));

type Event = Pick<Row<"ActivityEvent">, "action" | "actorId" | "entityId" | "findingId" | "metadata">;

/**
 * Queue an activity event, just written, for the people it means something is
 * waiting for. Never throws: what happened has already happened. One small query
 * when email is off.
 */
export async function queueEmails(db: Db, event: Event): Promise<void> {
  try {
    const kind = isActivityAction(event.action) ? EVENTS[event.action] : undefined;
    if (!kind) return;
    const org = await db.OrgSettings.where({ id: "org" }).select("emailEnabled").first();
    if (!org?.emailEnabled) return;

    const about: About | null = kind === "backup" ? { who: everything, row: {} } : kind === "inbox" ? await aboutReport(db, event) : kind === "link_opened" ? await aboutLink(db, event) : kind === "test_asked" || kind === "test_answer" ? await aboutAsk(db, kind, event) : kind === "clean_up" ? await aboutCleanUp(db, event) : await aboutFinding(db, kind, event);
    if (!about) return;
    const able = async (who: Where<"User">) => {
      const people = await db.User.where(who)
        .where((u) => and(u.isActive.eq(true), u.kind.eq("human"), u.role.some((r) => hasSome(r.permissions, emailNeeds(kind))), event.actorId ? u.id.neq(event.actorId) : everything()))
        .with(reader)
        .all();
      return people.filter((p) => canGetEmail(p, kind) && (about.customerId === undefined || letIn(viewerOf(p), about.customerId)));
    };
    let people = await able(about.who);
    if (!people.length && about.otherwise) people = await able(about.otherwise);
    await addAll(db, "Email", people.filter((p) => !p.emailOff.includes(kind)).map((p) => ({ userId: p.id, kind, ...about.row })));
  } catch (e) {
    console.error("[email] could not queue", event.action, e);
  }
}

interface About {
  who: Where<"User">;
  otherwise?: Where<"User">;
  /** Whose it is (null: the organisation's own). Whoever isn't let in there hears nothing. */
  customerId?: string | null;
  row: { findingId?: string; engagementId?: string; data?: Record<string, string> };
}

/** An agent that reports the same thing again adds to a report that was already told about. */
async function aboutReport(db: Db, event: Event): Promise<About | null> {
  if (!event.entityId || (event.metadata as { merged?: boolean } | null)?.merged) return null;
  const item = await db.InboxItem.where({ id: event.entityId }).select("id").include("system", (s) => s.select("customerId")).first();
  return { who: everything, customerId: item?.system?.customerId ?? null, row: { data: { item: event.entityId } } };
}

/** Whoever made a link hears once that it was used. */
async function aboutLink(db: Db, event: Event): Promise<About | null> {
  const { link: id, first } = (event.metadata ?? {}) as { link?: string; first?: boolean };
  if (!id || !first) return null;
  const link = await db.ReportLink.where({ id })
    .select("createdById")
    .include("version", (v) => always(v.select("engagementId").include("engagement", (e) => always(e.select("customerId")))))
    .first();
  if (!link) return null;
  const { engagementId, engagement } = link.version;
  return { who: person(link.createdById), customerId: engagement.customerId, row: { engagementId, data: { link: id } } };
}

/** A test somebody asks for. The team hears what was asked, whoever asked what became of it. The answer to a question is for the one who had it. */
async function aboutAsk(db: Db, kind: EmailKind, event: Event): Promise<About | null> {
  const r = event.entityId ? await db.TestRequest.where({ id: event.entityId }).select("id", "state", "customerId", "askedById", "contactId", "messages").first() : null;
  if (!r) return null;
  const about = { customerId: r.customerId, row: { data: { ask: r.id, state: r.state } } };
  if (kind === "test_answer") return { ...about, who: event.action === "planned_test_request" ? (u) => u.id.in(ids([r.askedById, r.contactId])) : person(r.askedById) };
  const asker = event.action === "answered_back" ? (r.messages as unknown as AskMessage[]).findLast((m) => m.from === "team")?.userId : null;
  return asker ? { ...about, who: person(asker), otherwise: everything } : { ...about, who: everything };
}

/** The lead, and the administrators: they set the time, and can keep an engagement longer. */
async function aboutCleanUp(db: Db, event: Event): Promise<About | null> {
  const e = event.entityId ? await db.Engagement.where({ id: event.entityId }).select("id", "customerId").first() : null;
  if (!e) return null;
  return { who: anyOf(onTeam(e.id, ["lead"]), (u) => u.role.some((r) => has(r.permissions, "settings.manage"))), customerId: e.customerId, row: { engagementId: e.id } };
}

async function aboutFinding(db: Db, kind: EmailKind, event: Event): Promise<About | null> {
  if (!event.findingId) return null;
  const f = await db.Finding.where({ id: event.findingId }).select("id", "engagementId", "systemId", "createdById", "assigneeId").include("engagement", (e) => always(e.select("customerId"))).first();
  if (!f) return null;
  const row = { findingId: f.id, engagementId: f.engagementId };
  const { customerId } = f.engagement;
  const theirFix = fixersOf((x) => x.id.eq(f.id));
  switch (kind) {
    case "released":
      return { who: followers(f.systemId, customerId), customerId, row };
    case "assigned":
      return { who: justAsked(event.metadata), customerId, row };
    case "retest_result":
      return { who: anyOf(followers(f.systemId, customerId), theirFix), customerId, row };
    case "retest_request":
      return { who: onTeam(f.engagementId, ["lead", "tester"]), otherwise: MANAGERS, customerId, row };
    case "review":
      return { who: onTeam(f.engagementId, ["lead", "reviewer"]), otherwise: MANAGERS, customerId, row };
    case "changes":
      return { who: person(f.assigneeId ?? f.createdById), customerId, row };
    case "comment": {
      const id = (event.metadata as { thread?: string } | null)?.thread;
      const thread = id ? await db.CommentThread.where({ id }).select("visibility").first() : null;
      if (!thread) return null;
      const internal = thread.visibility !== "shared";
      // What was internal once was written by the team, and may still be answered there.
      const tookPart: Where<"User"> = (u) =>
        u.comments.some((c) => and(c.thread.some({ findingId: f.id }), internal ? or(c.thread.some((t) => t.visibility.neq("shared")), c.sharedAt.isNotNull()) : everything()));
      const fixers = internal ? [] : (await db.User.where(theirFix).with(reader).all()).filter((p) => worksOnIt(p, customerId));
      const fixes: Where<"User"> = fixers.length ? (u) => u.id.in(fixers.map((p) => p.id)) : followers(f.systemId, customerId);
      return { who: anyOf(person(f.assigneeId ?? f.createdById), tookPart, internal ? nothing : fixes), customerId, row: { ...row, data: { thread: id! } } };
    }
    default:
      return null;
  }
}

/** Somebody whose fix it can be. When none of those who were asked can work on it any more, it is the owners' again. */
const worksOnIt = (p: Person, customerId: string | null) => canGetEmail(p, "deadline") && letIn(viewerOf(p), customerId);

const members = db.Group.fragment((g) => g.select("id").include("members", (m) => m.select("userId").include("user", (u) => always(u.with(reader)))));
/** Everybody who is on something, each of them once: by name, or in a group. */
const everybody = (people: { user: Person }[], groups: { group: { members: { user: Person }[] } }[]): Person[] => [
  ...new Map([...people, ...groups.flatMap((g) => g.group.members)].map(({ user }) => [user.id, user])).values(),
];

/**
 * Deadlines come without an event. Whoever fixes the finding hears about each one
 * twice at most: a week before, and when it has passed. A finding released today
 * was in today's email about new findings.
 */
export async function queueDeadlines(db: Db, now = new Date()): Promise<number> {
  const org = await db.OrgSettings.first({ id: "org" });
  if (!org?.emailEnabled || emailProblem(org)) return 0;
  const findings = await db.Finding.where((f) =>
    and(f.status.in(["open", "in_progress"]), f.dueAt.lte(new Date(now.getTime() + DEADLINE_NEAR_DAYS * DAY)), f.releasedAt.lt(new Date(now.getTime() - DAY))),
  )
    .select("id", "engagementId", "dueAt")
    .include("fixers", (x) => x.select("userId").include("user", (u) => always(u.with(reader))))
    .include("fixerGroups", (x) => x.select("groupId").include("group", (g) => always(g.with(members))))
    .include("system", (s) =>
      s
        .select("id")
        .include("owners", (o) => o.select("userId").include("user", (u) => always(u.with(reader))))
        .include("ownerGroups", (o) => o.select("groupId").include("group", (g) => always(g.with(members)))),
    )
    .include("engagement", (e) => always(e.select("customerId")))
    .all();
  const customers = [...new Set(findings.flatMap((f) => f.engagement.customerId ?? []))];
  const contacts = customers.length ? await db.User.where(anyOf(...customers.map(contactsAt))).with(reader).all() : [];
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
  const known = new Set((await db.Email.where((e) => and(e.kind.eq("deadline"), e.findingId.in(findings.map((f) => f.id)))).select("key").all()).map((e) => e.key));
  return addAll(db, "Email", rows.filter((r) => !known.has(r.key)), { skip: true });
}

/** Tells every administrator that a new version fixes a vulnerability in the one that runs: once for each version that does. */
export async function queueSecurityUpdate(db: Db, update: { from: string; to: string; fixedIn: string }): Promise<number> {
  const org = await db.OrgSettings.first({ id: "org" });
  if (!org?.emailEnabled || emailProblem(org)) return 0;
  const { fixedIn, ...data } = update;
  const people = (await db.User.where((u) => u.role.some((r) => hasSome(r.permissions, emailNeeds("security_update")))).with(reader).all()).filter((p) => canGetEmail(p, "security_update") && !p.emailOff.includes("security_update"));
  return addAll(db, "Email", people.map((p) => ({ userId: p.id, kind: "security_update", data, key: `security_update:${fixedIn}:${p.id}` })), { skip: true });
}

/**
 * One job per person whose first waiting row is old enough. The job keeps its
 * id, so a person never has two and nothing is sent twice at the same time;
 * what comes in while it waits to try again joins it.
 */
export async function queueEmailJobs(db: Db, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - GATHER_MS);
  return db.run(sql`
    INSERT INTO "Job" (id, type, payload, "maxAttempts", "runAfter", "createdAt")
    SELECT 'email:' || "userId", 'email', jsonb_build_object('userId', "userId"), ${EMAIL_PAUSES.length + 1}, ${now}, ${now}
    FROM "Email" WHERE status = 'queued' GROUP BY "userId" HAVING min("createdAt") <= ${cutoff}
    ON CONFLICT (id) DO UPDATE
      SET status = 'queued', attempts = 0, "runAfter" = EXCLUDED."runAfter", "createdAt" = EXCLUDED."createdAt", error = NULL, "finishedAt" = NULL
      WHERE "Job".status IN ('done', 'failed')`);
}

/** Try what waits after a failure again now, because the settings changed. */
export async function retryEmails(db: Db): Promise<void> {
  await db.Job.where({ type: "email", status: "queued" }).updateAndCount({ runAfter: new Date() });
}

/**
 * Closes what a worker was sending when it died: nobody knows whether it arrived,
 * so it isn't sent again. Then drops old rows, except those that remember that a
 * deadline which still counts, a system to test again or a security update has been told about.
 */
export async function tidyEmails(db: Db): Promise<void> {
  const before = new Date(Date.now() - KEEP_MS);
  await db.run(sql`
    UPDATE "Email" e SET status = 'failed', error = 'The worker stopped while sending this. It may have arrived.'
    WHERE e.status = 'sending' AND NOT EXISTS (SELECT 1 FROM "Job" j WHERE j.id = 'email:' || e."userId" AND j.status = 'running')`);
  await db.run(sql`
    DELETE FROM "Email" e WHERE e.status IN ('sent', 'failed', 'skipped') AND e."createdAt" < ${before}
      AND NOT (e.key IS NOT NULL AND EXISTS (
        SELECT 1 FROM "Finding" f WHERE f.id = e."findingId" AND f."dueAt" IS NOT NULL AND f.status NOT IN ('resolved', 'false_positive')
      ))
      AND NOT (e.key IS NOT NULL AND e.kind = 'security_update')
      AND NOT (e.key IS NOT NULL AND e.kind = 'test_due' AND EXISTS (SELECT 1 FROM "Engagement" x WHERE x.id = e."engagementId"))`);
  await db.Job.where((j) => and(j.type.eq("email"), j.status.in(["done", "failed"]), j.finishedAt.lt(before))).deleteAndCount();
}
