import { ACTIVITY, OPEN_ENGAGEMENTS, OWNER_VISIBLE_ACTIONS, QUIET_ACTIONS, SEVERITIES, WRITING_ROLES, findingRef, isActivityAction, isTesterRole, joinAway, type OwnWidgetId, type Severity } from "@flawtrail/core";
import { parseSla, allOf, always, and, count, everything, nothing, or, type Where } from "@flawtrail/db";
import type { Waiting } from "./home";
import { changedAssets, expiringCertificates, exposedAssets, newAssets, waitingReviews } from "./inventory/widgets";

// What the widgets of the home page show. Only those on somebody's page are
// asked for. Which ones they may have is decided in packages/core/src/dashboard.ts;
// here everything is read within their own reach (findingScope and the others in
// access.ts), so a widget never shows more than the page it links to.

const DAY = 86_400_000;
const LIST = 6;
const inDays = (n: number) => new Date(Date.now() + n * DAY);
const day = (d: Date) => d.toISOString().slice(0, 10);
const isWeekday = (d: string) => new Date(d).getUTCDay() % 6 > 0;

const isOpen: Where<"Finding"> = (f) => and(f.releasedAt.isNotNull(), f.status.in(OPEN_REMEDIATION));
const dated: Where<"Engagement"> = (e) => and(e.status.in(OPEN_ENGAGEMENTS), e.startDate.isNotNull(), e.endDate.isNotNull());

/** The worst first. The database doesn't know which severity is worse, so one after the other. */
async function worstFirst<T>(take: number, find: (severity: Severity, take: number) => Promise<T[]>): Promise<T[]> {
  const found: T[] = [];
  for (const severity of SEVERITIES) if (found.length < take) found.push(...(await find(severity, take - found.length)));
  return found;
}

const load = {
  async queue({ tester, counts, engagements, queue, requests, asks }: Waiting) {
    const [asked, tests, waiting, mine, review, changes, retests] = await Promise.all([requests(), asks(), counts(), engagements(), queue("review", (f) => f.updatedAt.asc()), queue("changes", (f) => f.updatedAt.desc()), queue("retests", (f) => f.statusChangedAt.asc())]);
    return { counts: waiting, requests: asked, asks: tests, queues: { review, changes, retests }, triage: tester ? mine.filter((e) => e.findings.triage > 0).map((e) => ({ id: e.id, code: e.code, title: e.title, submissions: e.findings.triage })) : [] };
  },

  // What they asked for: a question back first, then what isn't decided, and the days of what is planned.
  async asked({ user }: Waiting) {
    const rows = await db.TestRequest.where(asksFollowed(user))
      .where((t) => or(t.state.in(["question", "waiting"]), and(t.state.eq("planned"), t.engagement.some((e) => e.status.in(OPEN_ENGAGEMENTS))), and(t.state.eq("declined"), t.decidedAt.gt(inDays(-14)))))
      .orderBy((t) => t.updatedAt.desc())
      .limit(30)
      .with(askSelect)
      .all();
    const order = ["question", "waiting", "planned", "declined"];
    return (await askList(user, rows)).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state)).slice(0, LIST);
  },

  // In triage where they can take it in, and in the inbox when they sort that.
  async agents({ user, seen }: Waiting) {
    const inTriage: Where<"Finding"> = (f) => and(seen(f), f.state.eq("triage"), f.source.in(["agent", "import"]), f.engagement.some(writeScope(user)));
    const inInbox: Where<"InboxItem"> = (i) => and(inboxScope(user)(i), maySortInbox(user) ? everything() : nothing(), i.state.eq("waiting"), i.source.in(["agent", "plugin"]));
    const [a, b] = await Promise.all([db.Finding.where(inTriage).groupBy("severity").aggregate((all) => ({ n: all.count() })), db.InboxItem.where(inInbox).groupBy("severity").aggregate((all) => ({ n: all.count() }))]);
    const items = await worstFirst(LIST, async (severity, take) => {
      const [triage, inbox] = await Promise.all([
        db.Finding.where(inTriage).where({ severity }).orderBy((f) => f.createdAt.desc()).limit(take).select("id", "title", "severity", "source", "sourceDetail", "createdAt").include("createdBy", (u) => u.select("name")).include("engagement", (e) => always(e.select("id", "code"))).all(),
        db.InboxItem.where(inInbox).where({ severity }).orderBy((i) => i.createdAt.desc()).limit(take).select("id", "title", "severity", "source", "createdAt").include("reporter", (u) => u.select("name")).all(),
      ]);
      return [
        ...triage.map(({ sourceDetail, createdBy, createdAt, ...f }) => ({ ...f, from: sourceDetail || (createdBy?.name ?? ""), createdAt: createdAt.toISOString() })),
        ...inbox.map(({ reporter, createdAt, ...i }) => ({ ...i, engagement: null, from: reporter?.name ?? "", createdAt: createdAt.toISOString() })),
      ]
        .sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1))
        .slice(0, take);
    });
    return { items, bySeverity: sevCounts([...a, ...b]) };
  },

  async inbox({ user, counts }: Waiting) {
    const items = await db.InboxItem.where(inboxScope(user)).where({ state: "waiting" }).orderBy((i) => i.createdAt.desc()).limit(LIST).with(inboxListSelect).all();
    return { items: items.map((i) => inboxListItem(i, new Map())), total: (await counts()).inbox };
  },

  async retests({ queue, counts }: Waiting) {
    return { items: await queue("retests", (f) => f.statusChangedAt.asc()), total: (await counts()).retests };
  },

  async numbers({ counts, count }: Waiting) {
    const [{ mine, overdue, expiring }, dueSoon] = await Promise.all([counts(), count("dueSoon")]);
    return { mine, overdue, dueSoon, expiring };
  },
  deadlines: ({ queue }: Waiting) => queue("mine", (f) => f.dueAt.asc({ nulls: "last" })),
  released: ({ queue }: Waiting) => queue("released", (f) => f.releasedAt.desc()),
  expiring: ({ queue }: Waiting) => queue("expiring", (f) => f.riskUntil.asc()),

  async systems({ user }: Waiting) {
    const mine = await db.System.where(systemScope(user)).where({ archived: false }).where(lookedAfterBy(user.id)).orderBy((s) => s.name.asc()).select("id", "key", "name").all();
    const risk = await systemRisk(user, mine.map((s) => s.id));
    return mine.map((s) => ({ ...s, risk: risk.get(s.id)! }));
  },

  async posture({ seen }: Waiting) {
    const where = allOf(seen, isOpen);
    const [open, overdue] = await Promise.all([db.Finding.where(where).groupBy("severity").aggregate((all) => ({ n: all.count() })), count(db.Finding.where(where).where((f) => f.dueAt.lt(new Date())))]);
    return { open: sevCounts(open), overdue };
  },

  async due({ seen, findings }: Waiting) {
    const now = new Date();
    const open = db.Finding.where(seen).where(isOpen);
    const [items, overdue, soon] = await Promise.all([
      findings((f) => and(isOpen(f), f.dueAt.lt(inDays(14))), (f) => f.dueAt.asc(), LIST),
      count(open.where((f) => f.dueAt.lt(now))),
      count(open.where((f) => and(f.dueAt.gte(now), f.dueAt.lt(inDays(14))))),
    ]);
    return { items, overdue, soon };
  },

  async months({ user, seen }: Waiting) {
    const { since, unit } = await rangeBounds("12m", seen);
    return foundPer(unit, since, seen, await lockedFindingScope(user));
  },

  async fixes({ user, seen }: Waiting) {
    const { since } = await rangeBounds("12m", seen);
    const [{ bySeverity }, { slaDays }] = await Promise.all([timeToFix(since, seen, await lockedFindingScope(user)), orgSettings()]);
    const sla = parseSla(slaDays);
    return SEVERITIES.map((severity) => ({ severity, fixed: bySeverity[severity].count, days: bySeverity[severity].medianDays, deadline: sla[severity] }));
  },

  worst: ({ seen }: Waiting) => rankSystems(allOf(seen, isOpen), "open", 8),

  async risks({ seen, findings }: Waiting) {
    const accepted: Where<"Finding"> = (f) => and(f.releasedAt.isNotNull(), f.status.eq("risk_accepted"));
    const [active, items] = await Promise.all([
      count(db.Finding.where(seen).where(accepted).where((f) => or(f.riskUntil.isNull(), f.riskUntil.gt(new Date())))),
      findings((f) => and(accepted(f), f.riskUntil.lt(inDays(90))), (f) => f.riskUntil.asc(), LIST),
    ]);
    return { active, items };
  },

  // Leads who see every engagement but sit on no team get the organisation's open ones.
  async engagements({ user, viewAll, tester, reviewer, engagements }: Waiting) {
    const mine = await engagements();
    if (mine.length || !viewAll || !(tester || reviewer)) return { everyone: false, items: mine.slice(0, 10), more: Math.max(0, mine.length - 10) };
    const where = allOf(await engagementScope(user), (e) => e.status.in(OPEN_ENGAGEMENTS));
    const [rows, total] = await Promise.all([db.Engagement.where(where).orderBy((e) => e.updatedAt.desc()).limit(10).with(engagementListSelect).all(), count(db.Engagement.where(where))]);
    const tallies = await findingTallies(rows.map((e) => e.id));
    return { everyone: true, items: rows.map((e) => engagementListItem(e, tallies.get(e.id)!, user)), more: total - rows.length };
  },

  async weeks({ user }: Waiting) {
    const from = bucketStart(new Date(), "week");
    const until = new Date(from.getTime() + 42 * DAY);
    const where = allOf(fullScope(user), dated, (e) => and(e.startDate.lt(until), e.endDate.gte(from)));
    const [rows, total] = await Promise.all([db.Engagement.where(where).orderBy([(e) => e.startDate.asc(), (e) => e.code.asc()]).limit(8).select("id", "code", "title", "status", "startDate", "endDate").all(), count(db.Engagement.where(where))]);
    return { from: day(from), weeks: 6, items: rows.map(({ startDate, endDate, ...e }) => ({ ...e, start: day(startDate!), end: day(endDate!) })), more: total - rows.length };
  },

  // The next 20 working days: what is booked, and when somebody is away.
  async workload({ user }: Waiting) {
    const days = Array.from({ length: 28 }, (_, i) => day(inDays(i))).filter(isWeekday);
    const colleagues = allOf(peopleScope(user), (u) => u.customerId.isNull());
    const [people, booked, away] = await Promise.all([
      db.User.where(colleagues).select("id", "name").include("role", (r) => always(r.select("permissions"))).all(),
      db.Engagement.where(await engagementScope(user)).where(dated).where((e) => and(e.startDate.lte(inDays(28)), e.endDate.gte(new Date(days[0]!)))).select("startDate", "endDate").include("members", (e) => e.where((en) => en.role.in(WRITING_ROLES)).select("userId")).all(),
      awayOf(colleagues),
    ]);
    const within = (spans: { start: string; end: string }[]) => days.filter((d) => spans.some((s) => s.start <= d && d <= s.end));
    return {
      days: days.length,
      people: people
        .filter((p) => isTesterRole(p.role))
        .map(({ id, name }) => {
          const off = within(away.filter((a) => a.personId === id));
          const on = within(booked.filter((e) => e.members.some((m) => m.userId === id)).map((e) => ({ start: day(e.startDate!), end: day(e.endDate!) })));
          return { id, name, booked: on.filter((d) => !off.includes(d)).length, away: off.length };
        })
        .sort((a, b) => b.booked - a.booked || a.name.localeCompare(b.name))
        .slice(0, 10),
    };
  },

  async away({ user }: Waiting) {
    const colleagues = allOf(peopleScope(user), (u) => u.customerId.isNull());
    const [from, until] = [day(new Date()), day(inDays(30))];
    const coming = (await awayOf(colleagues)).filter((a) => a.end >= from && a.start <= until);
    const people = await db.User.where((u) => u.id.in(coming.map((a) => a.personId))).select("id", "name").all();
    // The same one can be there twice: added by hand, and from another system.
    return people.flatMap((person) => joinAway(coming.filter((a) => a.personId === person.id)).map((a) => ({ person, ...a }))).sort((a, b) => (a.start < b.start ? -1 : 1)).slice(0, 8);
  },

  async reports({ user }: Waiting) {
    const theirs = await engagementScope(user);
    const rows = await db.ReportVersion.where((r) => and(r.kind.eq("delivery"), r.engagement.some(theirs)))
      .orderBy((r) => r.createdAt.desc())
      .limit(LIST)
      .select("id", "number", "versionLabel", "createdAt")
      .include("engagement", (e) => always(e.select("id", "code", "title")))
      .all();
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  },

  assetChanges: changedAssets,
  newAssets,
  exposed: exposedAssets,
  certificates: expiringCertificates,
  assetReview: waitingReviews,

  // What happened lately where this person works: their engagements in full;
  // for owners, the remediation story of findings on their systems.
  async activity({ user, viewAll, myEngagements }: Waiting) {
    const owned = await ownedSystemIds(user);
    const [about, theirs] = await Promise.all([aboutSeen(user), engagementScope(user)]);
    const forOwners: Where<"ActivityEvent"> = (a) => and(a.action.in([...OWNER_VISIBLE_ACTIONS]), about(a));
    const near: Where<"ActivityEvent"> = viewAll
      ? (a) => or(a.engagement.some(wall(user)), and(a.engagementId.isNull(), a.system.some(wall(user))))
      : (a) =>
          or(
            a.engagementId.in(myEngagements),
            isContact(user) ? and(a.engagement.some(theirs), forOwners(a)) : and(a.systemId.in(owned), forOwners(a)),
          );
    // Also what nobody here did: a report that was opened by link, or somebody whose account is gone.
    const others: Where<"ActivityEvent"> = (a) => or(a.actorId.isNull(), a.actorId.neq(user.id));
    const events = await db.ActivityEvent.where((a) => and(others(a), a.createdAt.gt(inDays(-30)), a.action.notIn([...QUIET_ACTIONS])))
      .where(near)
      .orderBy((a) => a.createdAt.desc())
      .limit(25)
      .include("actor", (u) => u.select("id", "name", "kind"))
      .include("engagement", (e) => e.select("id", "code"))
      .include("system", (s) => s.select("id", "name"))
      .include("finding", (f) => f.select("id", "number", "title", "releasedAt"))
      .all();
    return (
      events
        // Owners never learn about unreleased work or internal discussion through the feed.
        .filter((e) => myEngagements.includes(e.engagementId ?? "") || viewAll || ((!e.finding || e.finding.releasedAt) && (e.action !== "commented" || (e.metadata as { visibility?: string })?.visibility === "shared")))
        .flatMap((e) => (isActivityAction(e.action) ? [{ ...e, action: e.action }] : []))
        .map((e) => ({
          id: e.id,
          action: e.action,
          icon: ACTIVITY[e.action].icon,
          createdAt: e.createdAt.toISOString(),
          actor: e.actor,
          engagement: e.engagement,
          system: e.engagement ? null : e.system,
          finding: e.finding ? { id: e.finding.id, ref: e.finding.number ? findingRef(e.finding.number) : null, title: e.finding.title } : null,
          gone: findingGone(e),
        }))
    );
  },

  note: async ({ user }: Waiting) => (await db.Dashboard.where({ userId: user.id }).select("note").first())?.note ?? "",
} satisfies Record<OwnWidgetId, (w: Waiting) => Promise<unknown>>;

export type WidgetData = { [K in OwnWidgetId]: Awaited<ReturnType<(typeof load)[K]>> };

export async function loadWidgets(w: Waiting, ids: OwnWidgetId[]): Promise<Partial<WidgetData>> {
  return Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await load[id](w)])));
}
