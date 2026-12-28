import { ASK_KIND_KEYS, ASK_LIMITS, ASK_PLACE_KEYS, OPEN_ASKS, askAnswersSchema, askQuestionsFor, askTitle, bySeverity, findingRef, isAway, isOpenAsk, readAskAnswers, readAskQuestions, takeAnswers, type AskAnswer, type AskMessage } from "@flawtrail/core";
import { asking as rules, allOf, always, and, type Change, type CollectionRowOf, count, type Db, everything, hasSome, json, type On, or, plus, type Row, sql, there, type Where } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import type { SessionUser } from "./auth";

// Tests that people ask for. Who may ask and who sees what is decided in
// packages/db/src/asking.ts, shared with the worker. Here is what the form may
// say, what each side reads of it, and what happens to a request when its
// systems or its engagement change.

export const { mayAsk, decidesAsks, askScope, asksToDecide, asksFollowed, isTimeAgain } = rules;

const HOUR = 60 * 60_000;
const refuse = (statusCode: number, statusMessage: string): never => {
  throw createError({ statusCode, statusMessage });
};
const dayOf = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

// ---------------------------------------------------------------------------
// The form

const date = z.iso.date().transform((d) => new Date(`${d}T00:00:00Z`)).nullable().default(null);
export const askSchema = z.object({
  systemIds: z.array(z.string().max(64)).max(ASK_LIMITS.systems).default([]),
  newSystems: z.array(z.string().trim().min(1).max(ASK_LIMITS.name)).max(ASK_LIMITS.systems).default([]),
  kind: z.enum(["", ...ASK_KIND_KEYS]).default(""),
  place: z.enum(["", ...ASK_PLACE_KEYS]).default(""),
  worries: z.string().trim().max(ASK_LIMITS.text).default(""),
  readyFrom: date,
  neededBy: date,
  why: z.string().trim().max(ASK_LIMITS.line).default(""),
  notOn: z.string().trim().max(ASK_LIMITS.line).default(""),
  contactId: z.string().max(64).nullable().default(null),
  answers: askAnswersSchema.default([]),
  /** The test before, when they ask to test again. */
  earlierId: z.string().max(64).nullable().default(null),
  sameScope: z.boolean().default(true),
  /** Send it to the security team, or keep it for later. */
  send: z.boolean(),
});
export type AskInput = z.infer<typeof askSchema>;

/** Whoever may ask, or 403. */
export async function requireAsker(event: H3Event): Promise<{ user: SessionUser; org: Row<"OrgSettings"> }> {
  const user = await requireUser(event);
  const org = await orgSettings();
  if (!mayAsk(user, org)) deny("You don't have permission to request tests. Ask an administrator.");
  return { user, org };
}

type Before = Pick<CollectionRowOf<ReturnType<typeof askSelect>>, "state" | "customerId" | "systemIds" | "contactId" | "earlierId" | "answers" | "readyFrom" | "neededBy">;

/**
 * What to keep of a form. A draft may be half done. What goes to the security
 * team has to be whole. `before` is what was there: a contact or a system that
 * stays needn't be theirs to choose any more.
 */
export async function askData(user: SessionUser, org: Row<"OrgSettings">, b: AskInput, before?: Before) {
  const ids = [...new Set(b.systemIds)];
  const found = await db.System.where((s) => s.id.in(ids)).where(before ? (s) => or(askScope(user, org)(s), and(and(s.id.in(before.systemIds), s.customerId.eq(before.customerId)), systemScope(user)(s))) : askScope(user, org)).select("id", "customerId").all();
  if (found.length !== ids.length) refuse(400, ids.length > 1 ? "You can't request a test of one of these systems. Choose other systems." : "You can't request a test of that system. Choose another.");
  if (new Set(found.map((s) => s.customerId)).size > 1) refuse(400, "The systems belong to different customers. Send one request per customer.");
  if (ids.length + b.newSystems.length > ASK_LIMITS.systems) refuse(400, `You can choose at most ${ASK_LIMITS.systems} systems per request.`);
  const customerId = found.length ? found[0]!.customerId : user.outside ? user.customers![0]! : (before?.customerId ?? null);
  if (!letIn(user, customerId)) refuse(400, "Choose one of the systems, so that it's clear which customer the test is for.");

  if (b.contactId && b.contactId !== before?.contactId) await requireParties(user, [{ kind: "person", id: b.contactId }], customerId, "Choose a different technical contact. That person can't see these systems.");
  const earlier = b.earlierId ? await db.Engagement.where({ id: b.earlierId, customerId }).where(await testedScope(user)).where((e) => e.systems.some((en) => en.systemId.in(ids))).select("id").first() : null;

  const sent = !!before && before.state !== "draft";
  const { answers, missing, wrong, reworded } = takeAnswers(askQuestionsFor(readAskQuestions(org.askQuestions), user.outside), b.answers, sent ? readAskAnswers(before.answers) : []);
  if (b.send) {
    if (!ids.length && !b.newSystems.length) refuse(400, "Choose what to test.");
    if (!b.kind) refuse(400, "Choose the type of test.");
    if (!b.place) refuse(400, "Choose the location.");
    if (reworded) refuse(409, "The questions changed while you were writing. Review them again.");
    if (wrong.length) refuse(400, `Choose one of the answers to “${wrong[0]!.question}”.`);
    if (missing.length) refuse(400, `Answer “${missing[0]!.question}” first.`);
    if (b.readyFrom && b.neededBy && b.neededBy < b.readyFrom) refuse(400, "The report is needed before the system is ready for testing. Choose other dates.");
    if (b.neededBy && dayOf(b.neededBy) !== (before?.neededBy ?? null) && dayOf(b.neededBy)! < dayOf(new Date())!) refuse(400, "The date the report is needed by has passed. Choose another.");
  }
  const { send: _, answers: given, systemIds: __, earlierId: ___, ...fields } = b;
  return {
    ...fields,
    readyFrom: dayOf(b.readyFrom),
    neededBy: dayOf(b.neededBy),
    systemIds: ids,
    customerId,
    earlierId: earlier?.id ?? null,
    // A draft keeps what was written, also when it isn't a good answer yet.
    answers: json(b.send ? answers : given.filter((a) => a.answer)),
  } satisfies Change<"TestRequest">;
}

/** Refuse when they have too much waiting already, or send it too often. */
export async function assertRoomToAsk(user: SessionUser, send: boolean, selfId?: string) {
  const mine = (states: string[]) => count(db.TestRequest.where((t) => and(t.askedById.eq(user.id), t.state.in(states), selfId ? t.id.neq(selfId) : everything())));
  if (send) {
    if ((await mine(OPEN_ASKS)) >= ASK_LIMITS.waiting) refuse(409, `${ASK_LIMITS.waiting} of your test requests are already waiting. Wait until some of them are planned, or withdraw one.`);
    await throttleKey(`ask:${user.id}`, { limit: 20, windowMs: HOUR, lockMs: 10 * 60_000 });
    return;
  }
  if (!selfId && (await mine(["draft"])) >= ASK_LIMITS.drafts) refuse(409, `You already have ${ASK_LIMITS.drafts} drafts. Send or delete one first.`);
  await throttleKey(`ask-draft:${user.id}`, { limit: 600, windowMs: HOUR, lockMs: 60_000 });
}

/** Prisma filter: the delivered engagements this person can open. */
export const testedScope = async (user: SessionUser): Promise<Where<"Engagement">> => allOf(await engagementScope(user), (e) => and(e.status.in(["delivered", "closed"]), e.deliveredAt.isNotNull()));

/** How the last test ended, for whoever wants another: only what they can see of it. */
export async function lastTest(user: SessionUser, id: string, systemIds: string[]) {
  const e = await db.Engagement.where({ id })
    .where(await testedScope(user))
    .select("id", "code", "type", "deliveredAt", "customerId")
    .include("scope", (s) => s.select("inScope", "systemId"))
    .include("systems", (e) => e.select("systemId"))
    .first();
  if (!e) return null;
  const found = (f: On<"Finding"> | On<"LockedFinding">) => and(f.engagementId.eq(e.id), f.releasedAt.isNotNull(), systemIds.length ? f.systemId.in(systemIds) : everything());
  const [there, away] = await Promise.all([
    db.Finding.where(await findingScope(user)).where(found).select("status").all(),
    db.LockedFinding.where(await lockedFindingScope(user)).where(found).select("status").all(),
  ]);
  const findings = [...there, ...away];
  const scope = e.scope.filter((s) => !s.systemId || !systemIds.length || systemIds.includes(s.systemId));
  return {
    id: e.id,
    code: e.code,
    type: e.type,
    customerId: e.customerId,
    deliveredAt: iso(e.deliveredAt)!,
    systemIds: e.systems.map((s) => s.systemId),
    findings: { total: findings.length, fixed: findings.filter((f) => f.status === "resolved").length, open: findings.filter((f) => isStillOpen(f.status)).length },
    scope: { in: scope.filter((s) => s.inScope).length, out: scope.filter((s) => !s.inScope).length },
  };
}
const isStillOpen = (status: string | null) => (OPEN_REMEDIATION as string[]).includes(status ?? "");

// ---------------------------------------------------------------------------
// What each side reads

const name = db.User.fragment((u) => u.select("id", "name", "title"));
export const askSelect = db.TestRequest.fragment((t) =>
  t
    .select(
      "id", "state", "news", "customerId", "systemIds", "newSystems", "kind", "place", "worries", "readyFrom", "neededBy", "why", "notOn",
      "contactId", "answers", "earlierId", "sameScope", "messages", "revision", "reason", "askedById", "decidedAt", "sentAt", "createdAt", "updatedAt",
    )
    .include("askedBy", (u) => u.with(name))
    .include("contact", (u) => u.with(name))
    .include("decidedBy", (u) => u.with(name))
    .include("customer", (c) => c.with(customerSelect))
    .include("earlier", (e) => e.select("id", "code", "deliveredAt"))
    .include("engagement", (e) =>
      e.select("id", "code", "title", "status", "startDate", "endDate", "deliveredAt").include("members", (m) => m.where({ role: "lead" }).select("userId").include("user", (u) => always(u.with(name)))),
    ),
);
export type AskRow = CollectionRowOf<ReturnType<typeof askSelect>>;

/** Whether they asked for it, answer its technical questions, or decide about it. */
export interface AskSides {
  mine: boolean;
  contact: boolean;
  team: boolean;
}

/** The request, or 404 when it doesn't exist or isn't theirs to see. */
export async function requireAsk(event: H3Event, id: string): Promise<{ user: SessionUser; ask: AskRow; sides: AskSides }> {
  const user = await requireUser(event);
  const [ask, team] = await Promise.all([
    db.TestRequest.where({ id }).where((t) => or(asksFollowed(user)(t), asksToDecide(user)(t))).with(askSelect).first(),
    count(db.TestRequest.where({ id }).where(asksToDecide(user))),
  ]);
  if (!ask) notFound("That request");
  return { user, ask, sides: { mine: ask.askedById === user.id, contact: ask.contactId === user.id, team: team > 0 } };
}

export const askMessages = (kept: unknown): AskMessage[] => (Array.isArray(kept) ? (kept as unknown as AskMessage[]) : []);
export const askedNames = (systems: { name: string }[], ask: Pick<AskRow, "newSystems">): string[] => [...systems.map((s) => s.name), ...ask.newSystems];

/** Requests as a list shows them. `side`: whoever reads it, as in askStateMeta. */
export async function askList(user: SessionUser, rows: AskRow[]) {
  const systems = await rules.askedSystems(db, rows);
  return rows.map((r) => {
    const last = askMessages(r.messages).at(-1);
    return {
      id: r.id,
      title: askTitle(askedNames(systems.get(r.id)!, r)),
      state: r.state,
      news: r.news,
      mine: r.askedById === user.id,
      askedBy: r.askedBy?.name ?? "",
      customer: customerOf(user, r.customer),
      sentAt: iso(r.sentAt),
      updatedAt: iso(r.updatedAt)!,
      neededBy: r.neededBy,
      /** When it was tested before, for one that asks to test again. */
      testedAt: iso(r.earlier?.deliveredAt),
      question: r.state === "question" && last?.from === "team" ? last.text.slice(0, 200) : "",
      planned: r.state === "planned" && r.engagement ? { start: dayOf(r.engagement.startDate), end: dayOf(r.engagement.endDate) } : null,
    };
  });
}

/** One request in full, as far as this side of it may read. */
export async function askDetail(user: SessionUser, r: AskRow, sides: AskSides) {
  const systems = (await rules.askedSystems(db, [r])).get(r.id)!;
  const whole = sides.mine || sides.team;
  const messages = whole ? askMessages(r.messages) : [];
  const people = new Map((await db.User.where((u) => u.id.in(messages.map((m) => m.userId))).with(name).all()).map((p) => [p.id, p.name]));
  const e = r.engagement;
  const opens = e && (await count(db.Engagement.where({ id: e.id }).where(await engagementScope(user)))) > 0;
  const owner = !!r.askedById && systems.length > 0 && (await count(db.System.where((sy) => sy.id.in(systems.map((s) => s.id))).where(rules.ownedBy(r.askedById)))) > 0;
  const open = isOpenAsk(r.state);
  return {
    id: r.id,
    title: askTitle(askedNames(systems, r)),
    state: r.state,
    news: r.news,
    sides,
    askedBy: r.askedBy && { ...r.askedBy, owner },
    customer: customerOf(user, r.customer),
    systems,
    newSystems: r.newSystems,
    kind: r.kind,
    place: r.place,
    readyFrom: r.readyFrom,
    neededBy: r.neededBy,
    contact: r.contact,
    // What they wrote is between them and the security team.
    worries: whole ? r.worries : "",
    why: whole ? r.why : "",
    notOn: whole ? r.notOn : "",
    answers: whole ? readAskAnswers(r.answers) : [],
    messages: messages.map((m) => ({ id: m.id, from: m.from, by: people.get(m.userId) ?? "", text: m.text, at: m.at })),
    reason: whole ? r.reason : "",
    sameScope: r.sameScope,
    revision: r.revision,
    decidedBy: r.decidedBy?.name ?? "",
    decidedAt: iso(r.decidedAt),
    sentAt: iso(r.sentAt),
    createdAt: iso(r.createdAt)!,
    updatedAt: iso(r.updatedAt)!,
    /** What it became. The dates are for whoever asked, the rest for whoever can open it. */
    engagement: e && { id: opens ? e.id : null, code: opens ? e.code : null, start: dayOf(e.startDate), end: dayOf(e.endDate), status: e.status, deliveredAt: iso(e.deliveredAt), lead: e.members[0]?.user ?? null },
    can: { change: sides.mine && open, withdraw: sides.mine && open, answer: sides.mine && r.state === "question", decide: sides.team && open },
    before: sides.team && open ? await testedBefore(user, r) : null,
  };
}

/** The last test of these systems that this person sees in full, and what a new one can take from it. */
export async function testedBefore(user: SessionUser, r: Pick<AskRow, "customerId" | "systemIds" | "earlierId">) {
  const tests = db.Engagement.where(fullScope(user))
    .where((e) => and(e.customerId.eq(r.customerId), e.status.in(["delivered", "closed"]), e.deliveredAt.isNotNull(), e.systems.some((s) => s.systemId.in(r.systemIds))))
    .select("id", "code", "type", "deliveredAt", "themeId", "lock")
    .include("theme", (t) => t.select("id", "name"))
    .include("scope", (s) =>
      s
        .where((x) => or(x.systemId.isNull(), x.systemId.in(r.systemIds)))
        .orderBy([(x) => x.order.asc(), (x) => x.createdAt.asc()])
        .select("kind", "value", "notes", "inScope", "systemId"),
    )
    .include("checklists", (c) =>
      c
        .orderBy((x) => x.createdAt.asc())
        .select("templateId", "name")
        .include("items", (i) => i.orderBy((x) => x.order.asc()).select("ref", "section", "title", "guidance")),
    );
  const e = (r.earlierId && (await tests.where({ id: r.earlierId }).first())) || (await tests.orderBy((e) => e.deliveredAt.desc()).first());
  if (!e) return null;
  const stillOpen = (f: On<"Finding"> | On<"LockedFinding">) => and(f.engagementId.eq(e.id), f.systemId.in(r.systemIds), f.releasedAt.isNotNull(), f.status.in(OPEN_REMEDIATION));
  const [open, away, theme] = await Promise.all([
    count(db.Finding.where(stillOpen)),
    count(db.LockedFinding.where(stillOpen)),
    e.themeId ? count(db.Theme.where({ id: e.themeId, archived: false }).where(themeScope(user))) : 0,
  ]);
  return { id: e.id, code: e.code, type: e.type, deliveredAt: iso(e.deliveredAt)!, locked: isAway(e.lock), open: open + away, theme: theme ? e.theme : null, scope: e.scope, checklists: e.checklists };
}

// ---------------------------------------------------------------------------
// What happens to it

/**
 * Changes a request that is still open, one at a time: whoever comes second sees
 * what the first one did. `change` gets it as it is now, and says what becomes of it.
 */
export async function changeAsk(id: string, change: (now: { state: string; messages: AskMessage[]; answers: AskAnswer[]; revision: number }) => Change<"TestRequest">): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run(sql`SELECT 1 FROM "TestRequest" WHERE id = ${id} FOR UPDATE`);
    const now = await tx.TestRequest.where({ id }).select("state", "messages", "answers", "revision").first();
    if (!now) notFound("That request");
    if (!isOpenAsk(now.state)) refuse(409, "Somebody else has already answered this request. Reload the page to see it.");
    there(await tx.TestRequest.where({ id }).updateFirst(change({ ...now, messages: askMessages(now.messages), answers: readAskAnswers(now.answers) })));
  });
}

/** For the audit log: what it was about, by name, and never what somebody wrote. */
export async function askAudit(r: Pick<AskRow, "id" | "customerId" | "systemIds" | "newSystems">) {
  const systems = (await rules.askedSystems(db, [r])).get(r.id)!;
  // One system: whoever listens, a webhook or a plugin, can look it up.
  const systemId = systems.length === 1 && !r.newSystems.length ? systems[0]!.id : null;
  return { entityType: "test_request" as const, entityId: r.id, systemId, metadata: { name: askTitle(askedNames(systems, r)) } };
}

/** Systems went to another customer: what was asked about them goes along, or no longer names them when it is about others too. */
export async function moveAsks(tx: Db, systemIds: string[], to: string | null): Promise<void> {
  const rows = await tx.TestRequest.where((t) => hasSome(t.systemIds, systemIds)).select("id", "systemIds", "contactId", "earlierId", "engagementId").all();
  for (const r of rows) {
    const left = r.systemIds.filter((id) => !systemIds.includes(id));
    // Its engagement went along with all of its systems.
    if (left.length && !r.engagementId) {
      const stays = r.earlierId ? await count(tx.Engagement.where((e) => and(e.id.eq(r.earlierId!), e.systems.some((en) => en.systemId.in(left))))) : 0;
      there(await tx.TestRequest.where({ id: r.id }).updateFirst((t) => ({ systemIds: left, earlierId: stays ? r.earlierId : null, revision: plus(t.revision, 1) })));
      continue;
    }
    const known = r.contactId ? await count(tx.User.where({ id: r.contactId }).where(peopleFor(to))) : 0;
    there(await tx.TestRequest.where({ id: r.id }).updateFirst((t) => ({ customerId: to, contactId: known ? r.contactId : null, revision: plus(t.revision, 1) })));
  }
}

// ---------------------------------------------------------------------------
// Again and again

/** When systems were tested last and should be again, as this person sees it. */
export async function rhythmFor(user: SessionUser, systems: { id: string; retestMonths: number | null }[]) {
  const [org, seen] = await Promise.all([orgSettings(), engagementScope(user)]);
  return new Map([...(await rules.rhythmOf(db, systems, org, { seen }))].map(([id, r]) => [id, { months: r.months, nextBy: r.next ? dayOf(r.next.by) : null, again: isTimeAgain(r) ? (r.next!.state as "soon" | "late") : null, last: r.last && { ...r.last, deliveredAt: iso(r.last.deliveredAt)! } }]));
}

// ---------------------------------------------------------------------------
// On an engagement

/** What somebody asked for, for the team that tests it. */
export async function askedForIn(user: SessionUser, engagementId: string) {
  const r = await db.TestRequest.where({ engagementId }).with(askSelect).first();
  if (!r) return null;
  return {
    id: (decidesAsks(user) && letIn(user, r.customerId)) || r.askedById === user.id ? r.id : null,
    askedBy: r.askedBy,
    contact: r.contact,
    kind: r.kind,
    place: r.place,
    worries: r.worries,
    readyFrom: r.readyFrom,
    neededBy: r.neededBy,
    why: r.why,
    notOn: r.notOn,
    answers: readAskAnswers(r.answers),
    messages: askMessages(r.messages).map((m) => ({ id: m.id, from: m.from, text: m.text, at: m.at })),
  };
}

const FROM_LAST_TIME = 100;
/**
 * The findings of the test before that were still open when this one was
 * planned, with where they stand now: whoever tests looks at them first. Those
 * somebody can't open are only counted.
 */
export async function fromLastTime(user: SessionUser, e: { id: string; earlierId: string | null; createdAt: Date }) {
  const earlier = e.earlierId ? await db.Engagement.where({ id: e.earlierId }).select("id", "code", "deliveredAt", "lock").first() : null;
  if (!earlier) return null;
  const where: Where<"Finding"> = (f) => and(f.engagementId.eq(earlier.id), f.releasedAt.isNotNull(), f.system.some((s) => s.engagements.some({ engagementId: e.id })), or(f.status.in(OPEN_REMEDIATION), f.statusChangedAt.gt(e.createdAt)));
  const seen = await findingScope(user);
  const [rows, total, opens] = await Promise.all([
    db.Finding.where(where).where(seen).orderBy((f) => f.number.asc()).limit(FROM_LAST_TIME).select("id", "number", "title", "severity", "status").include("system", (s) => s.select("key", "name")).all(),
    count(db.Finding.where(where)),
    count(db.Engagement.where({ id: earlier.id }).where(await engagementScope(user))),
  ]);
  return { id: opens ? earlier.id : null, code: earlier.code, deliveredAt: iso(earlier.deliveredAt), locked: isAway(earlier.lock), findings: rows.sort(bySeverity).map(({ number, ...f }) => ({ ...f, ref: number ? findingRef(number, earlier.code) : null })), more: total - rows.length };
}

/** Whether the systems of a delivered engagement can be tested again from here, and whether it is time. */
export async function testAgainAfter(user: SessionUser, e: { id: string; status: string; deliveredAt: Date | null; systems: { systemId: string }[] }) {
  if (!e.deliveredAt || !["delivered", "closed"].includes(e.status)) return null;
  const org = await orgSettings();
  const systems = await db.System.where((sy) => and(sy.id.in(e.systems.map((s) => s.systemId)), sy.archived.eq(false))).where(systemScope(user)).select("id", "name", "retestMonths").all();
  const [rhythm, may] = await Promise.all([rhythmFor(user, systems), count(db.System.where((sy) => sy.id.in(systems.map((s) => s.id))).where(askScope(user, org)))]);
  // Only what wasn't tested once more since.
  const due = systems.flatMap((s) => {
    const r = rhythm.get(s.id)!;
    return r.again && r.last?.id === e.id ? [{ name: s.name, by: r.nextBy!, state: r.again }] : [];
  });
  return { may: may > 0, due: due.sort((a, b) => (a.by < b.by ? -1 : 1)) };
}
