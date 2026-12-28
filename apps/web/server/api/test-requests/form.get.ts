import { ASK_LIMITS, askQuestionsFor, earlierAnswer, isAskPlace, kindOfType, readAskAnswers, readAskQuestions } from "@flawtrail/core";
import { and, count, hasSome, nothing, or } from "@flawtrail/db";
import { z } from "zod";

// The form to ask for a test: the systems they can choose, what the
// organisation asks, and what is filled in already. `request`: a draft, or one
// they sent and want to change. `again`: the test before. `preview`: how it
// looks, for whoever decides what it asks.
const query = z.object({ request: z.string().max(64).optional(), again: z.string().max(64).optional(), system: z.string().max(64).optional(), preview: z.enum(["1"]).optional() });
const EMPTY = { systemIds: [] as string[], newSystems: [] as string[], kind: "", place: "", worries: "", readyFrom: null as string | null, neededBy: null as string | null, why: "", notOn: "", contactId: null as string | null, answers: [] as { id: string; question: string; answer: string }[], earlierId: null as string | null, sameScope: true };

export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const q = queryValid(event, query);
  const preview = !!q.preview && can(me, "settings.manage");
  const { user, org } = preview ? { user: me, org: await orgSettings() } : await requireAsker(event);
  const questions = askQuestionsFor(readAskQuestions(org.askQuestions), user.outside);

  const mine = q.request
    ? await db.TestRequest.where({ id: q.request, askedById: user.id })
        .where((t) => t.state.in(["draft", "waiting", "question"]))
        .where(asksFollowed(user))
        .with(askSelect)
        .first()
    : null;
  if (q.request && !mine) notFound("That request");
  const systems = await db.System.where((s) => or(askScope(user, org)(s), mine ? and(s.id.in(mine.systemIds), s.customerId.eq(mine.customerId), systemScope(user)(s)) : nothing()))
    .orderBy((s) => s.name.asc())
    .limit(1000)
    .select("id", "key", "name", "customerId", "retestMonths")
    .include("customer", (c) => c.with(customerSelect))
    .include("owners", (o) => o.where((x) => x.user.some({ isActive: true, kind: "human" })).orderBy((x) => x.createdAt.asc()).select("role", "userId"))
    .all();
  const theirs = new Set(systems.map((s) => s.id));

  const values = { ...EMPTY };
  let last: Awaited<ReturnType<typeof lastTest>> = null;
  if (mine) {
    Object.assign(values, {
      systemIds: mine.systemIds.filter((id) => theirs.has(id)), newSystems: mine.newSystems, kind: mine.kind, place: mine.place, worries: mine.worries, why: mine.why, notOn: mine.notOn, contactId: mine.contactId,
      readyFrom: mine.readyFrom, neededBy: mine.neededBy, answers: readAskAnswers(mine.answers), earlierId: mine.earlierId, sameScope: mine.sameScope,
    });
    if (mine.earlierId) last = await lastTest(user, mine.earlierId, values.systemIds);
  } else if (q.again) {
    const before = await lastTest(user, q.again, q.system && theirs.has(q.system) ? [q.system] : []);
    const ids = (before?.systemIds ?? []).filter((id) => theirs.has(id) && (!q.system || id === q.system)).slice(0, ASK_LIMITS.systems);
    if (!before || !ids.length) notFound("That test");
    last = ids.length === before.systemIds.length ? before : await lastTest(user, before.id, ids);
    // How they asked the last time. Somebody else's words stay with them, except for whoever plans the tests.
    const asked = await db.TestRequest.where((t) => and(hasSome(t.systemIds, ids), t.state.in(["planned", "waiting", "question"])))
      .where((t) => or(t.askedById.eq(user.id), asksToDecide(user)(t)))
      .orderBy((t) => t.sentAt.desc())
      .select("kind", "place", "contactId", "answers")
      .first();
    const owners = systems.filter((s) => ids.includes(s.id)).flatMap((s) => s.owners);
    const contact = asked?.contactId ?? (owners.find((o) => o.role === "technical") ?? owners[0])?.userId ?? null;
    const known = contact ? await count(db.User.where({ id: contact, isActive: true, kind: "human" }).where(peopleNear(user)).where(peopleFor(before.customerId))) : 0;
    Object.assign(values, {
      systemIds: ids,
      kind: kindOfType(before.type) || (asked?.kind ?? ""),
      place: asked && isAskPlace(asked.place) ? asked.place : "",
      contactId: known ? contact : null,
      answers: questions.map((x) => ({ id: x.id, question: x.question, answer: earlierAnswer(x, readAskAnswers(asked?.answers)) })).filter((a) => a.answer),
      earlierId: before.id,
    });
  } else if (q.system && theirs.has(q.system)) values.systemIds = [q.system];
  if (!values.contactId && !mine && !q.again) values.contactId = user.id;

  const rhythm = values.earlierId ? await rhythmFor(user, systems.filter((s) => values.systemIds.includes(s.id)).slice(0, 1)) : null;
  const contact = values.contactId ? await db.User.where({ id: values.contactId }).where(peopleNear(user)).select("id", "name", "title").first() : null;
  return {
    id: mine?.id ?? null,
    state: mine?.state ?? null,
    revision: mine?.revision ?? null,
    organisation: org.orgName,
    systems: systems.map((s) => ({ id: s.id, key: s.key, name: s.name, customerId: s.customerId, customer: customerOf(user, s.customer)?.name ?? null })),
    questions,
    values: { ...values, contactId: contact?.id ?? null },
    contact,
    last: last && { id: last.id, code: last.code, type: last.type, deliveredAt: last.deliveredAt, findings: last.findings, scope: last.scope },
    /** How often the system is tested, when that is decided. */
    months: rhythm?.values().next().value?.months ?? 0,
  };
});
