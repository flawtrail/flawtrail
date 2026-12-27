import { ACTIVITY, OPEN_ENGAGEMENTS, OWNER_VISIBLE_ACTIONS, SEVERITIES, WRITING_ROLES, findingRef, isTesterRole, joinAway, type ActivityAction, type OwnWidgetId, type Severity } from "@flawtrail/core";
import { parseSla, type Prisma } from "@flawtrail/db";
import type { Waiting } from "./home";

// What the widgets of the home page show. Only those on somebody's page are
// asked for. Which ones they may have is decided in packages/core/src/dashboard.ts;
// here everything is read within their own reach (findingScope and the others in
// access.ts), so a widget never shows more than the page it links to.

const DAY = 86_400_000;
const LIST = 6;
const inDays = (n: number) => new Date(Date.now() + n * DAY);
const day = (d: Date) => d.toISOString().slice(0, 10);
const isWeekday = (d: string) => new Date(d).getUTCDay() % 6 > 0;

const isOpen = { releasedAt: { not: null }, status: { in: OPEN_REMEDIATION } } satisfies Prisma.FindingWhereInput;
const dated = { status: { in: OPEN_ENGAGEMENTS }, startDate: { not: null }, endDate: { not: null } } satisfies Prisma.EngagementWhereInput;

/** The worst first. The database doesn't know which severity is worse, so one after the other. */
async function worstFirst<T>(take: number, find: (severity: Severity, take: number) => Promise<T[]>): Promise<T[]> {
  const found: T[] = [];
  for (const severity of SEVERITIES) if (found.length < take) found.push(...(await find(severity, take - found.length)));
  return found;
}

const load = {
  async queue({ tester, counts, engagements, queue, requests, asks }: Waiting) {
    const [asked, tests, waiting, mine, review, changes, retests] = await Promise.all([requests(), asks(), counts(), engagements(), queue("review", { updatedAt: "asc" }), queue("changes", { updatedAt: "desc" }), queue("retests", { statusChangedAt: "asc" })]);
    return { counts: waiting, requests: asked, asks: tests, queues: { review, changes, retests }, triage: tester ? mine.filter((e) => e.findings.triage > 0).map((e) => ({ id: e.id, code: e.code, title: e.title, submissions: e.findings.triage })) : [] };
  },

  // What they asked for: a question back first, then what isn't decided, and the days of what is planned.
  async asked({ user }: Waiting) {
    const open = { state: { in: ["question", "waiting"] } };
    const planned = { state: "planned", engagement: { status: { in: OPEN_ENGAGEMENTS } } };
    const rows = await prisma.testRequest.findMany({ where: { AND: [asksFollowed(user), { OR: [open, planned, { state: "declined", decidedAt: { gt: inDays(-14) } }] }] }, orderBy: { updatedAt: "desc" }, take: 30, select: askSelect });
    const order = ["question", "waiting", "planned", "declined"];
    return (await askList(user, rows)).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state)).slice(0, LIST);
  },

  // In triage where they can take it in, and in the inbox when they sort that.
  async agents({ user, seen }: Waiting) {
    const inTriage: Prisma.FindingWhereInput = { AND: [seen, { state: "triage", source: { in: ["agent", "import"] }, engagement: writeScope(user) }] };
    const inInbox: Prisma.InboxItemWhereInput = { AND: [inboxScope(user), maySortInbox(user) ? {} : { id: { in: [] } }, { state: "waiting", source: { in: ["agent", "plugin"] } }] };
    const [a, b] = await Promise.all([prisma.finding.groupBy({ by: ["severity"], where: inTriage, _count: { _all: true } }), prisma.inboxItem.groupBy({ by: ["severity"], where: inInbox, _count: { _all: true } })]);
    const items = await worstFirst(LIST, async (severity, take) => {
      const [triage, inbox] = await Promise.all([
        prisma.finding.findMany({ where: { AND: [inTriage, { severity }] }, orderBy: { createdAt: "desc" }, take, select: { id: true, title: true, severity: true, source: true, sourceDetail: true, createdAt: true, createdBy: { select: { name: true } }, engagement: { select: { id: true, code: true } } } }),
        prisma.inboxItem.findMany({ where: { AND: [inInbox, { severity }] }, orderBy: { createdAt: "desc" }, take, select: { id: true, title: true, severity: true, source: true, createdAt: true, reporter: { select: { name: true } } } }),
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
    const items = await prisma.inboxItem.findMany({ where: { AND: [inboxScope(user), { state: "waiting" }] }, select: inboxListSelect, orderBy: { createdAt: "desc" }, take: LIST });
    return { items: items.map((i) => inboxListItem(i, new Map())), total: (await counts()).inbox };
  },

  async retests({ queue, counts }: Waiting) {
    return { items: await queue("retests", { statusChangedAt: "asc" }), total: (await counts()).retests };
  },

  async numbers({ counts, count }: Waiting) {
    const [{ mine, overdue, expiring }, dueSoon] = await Promise.all([counts(), count("dueSoon")]);
    return { mine, overdue, dueSoon, expiring };
  },
  deadlines: ({ queue }: Waiting) => queue("mine", { dueAt: { sort: "asc", nulls: "last" } }),
  released: ({ queue }: Waiting) => queue("released", { releasedAt: "desc" }),
  expiring: ({ queue }: Waiting) => queue("expiring", { riskUntil: "asc" }),

  async systems({ user }: Waiting) {
    const mine = await prisma.system.findMany({ where: { AND: [systemScope(user), { archived: false }, lookedAfterBy(user.id)] }, orderBy: { name: "asc" }, select: { id: true, key: true, name: true } });
    const risk = await systemRisk(user, mine.map((s) => s.id));
    return mine.map((s) => ({ ...s, risk: risk.get(s.id)! }));
  },

  async posture({ seen }: Waiting) {
    const where = { AND: [seen, isOpen] };
    const [open, overdue] = await Promise.all([prisma.finding.groupBy({ by: ["severity"], where, _count: { _all: true } }), prisma.finding.count({ where: { AND: [where, { dueAt: { lt: new Date() } }] } })]);
    return { open: sevCounts(open), overdue };
  },

  async due({ seen, findings }: Waiting) {
    const now = new Date();
    const by = (dueAt: Prisma.DateTimeNullableFilter) => prisma.finding.count({ where: { AND: [seen, isOpen, { dueAt }] } });
    const [items, overdue, soon] = await Promise.all([findings({ AND: [isOpen, { dueAt: { lt: inDays(14) } }] }, { dueAt: "asc" }, LIST), by({ lt: now }), by({ gte: now, lt: inDays(14) })]);
    return { items, overdue, soon };
  },

  async months({ seen }: Waiting) {
    const { since, unit } = await rangeBounds("12m", seen);
    return foundPer(unit, since, await prisma.finding.findMany({ where: { AND: [seen, { releasedAt: { gte: since } }] }, select: { severity: true, releasedAt: true } }));
  },

  async fixes({ seen }: Waiting) {
    const { since } = await rangeBounds("12m", seen);
    const [rows, { slaDays }] = await Promise.all([
      prisma.finding.findMany({ where: { AND: [seen, { releasedAt: { not: null }, status: "resolved", resolvedAt: { gte: since } }] }, select: { severity: true, releasedAt: true, resolvedAt: true } }),
      orgSettings(),
    ]);
    const sla = parseSla(slaDays);
    const { bySeverity } = timeToFix(rows);
    return SEVERITIES.map((severity) => ({ severity, fixed: bySeverity[severity].count, days: bySeverity[severity].medianDays, deadline: sla[severity] }));
  },

  worst: ({ seen }: Waiting) => rankSystems({ AND: [seen, isOpen] }, "open", 8),

  async risks({ seen, findings }: Waiting) {
    const accepted = { releasedAt: { not: null }, status: "risk_accepted" };
    const [active, items] = await Promise.all([
      prisma.finding.count({ where: { AND: [seen, accepted, { OR: [{ riskUntil: null }, { riskUntil: { gt: new Date() } }] }] } }),
      findings({ AND: [accepted, { riskUntil: { lt: inDays(90) } }] }, { riskUntil: "asc" }, LIST),
    ]);
    return { active, items };
  },

  // Leads who see every engagement but sit on no team get the organisation's open ones.
  async engagements({ user, viewAll, tester, reviewer, engagements }: Waiting) {
    const mine = await engagements();
    if (mine.length || !viewAll || !(tester || reviewer)) return { everyone: false, items: mine.slice(0, 10), more: Math.max(0, mine.length - 10) };
    const where = { AND: [await engagementScope(user), { status: { in: OPEN_ENGAGEMENTS } }] };
    const [rows, total] = await Promise.all([prisma.engagement.findMany({ where, select: engagementListSelect, orderBy: { updatedAt: "desc" }, take: 10 }), prisma.engagement.count({ where })]);
    const tallies = await findingTallies(rows.map((e) => e.id));
    return { everyone: true, items: rows.map((e) => engagementListItem(e, tallies.get(e.id)!, user)), more: total - rows.length };
  },

  async weeks({ user }: Waiting) {
    const from = bucketStart(new Date(), "week");
    const until = new Date(from.getTime() + 42 * DAY);
    const where = { AND: [fullScope(user), dated, { startDate: { lt: until }, endDate: { gte: from } }] };
    const [rows, total] = await Promise.all([prisma.engagement.findMany({ where, orderBy: [{ startDate: "asc" }, { code: "asc" }], take: 8, select: { id: true, code: true, title: true, status: true, startDate: true, endDate: true } }), prisma.engagement.count({ where })]);
    return { from: day(from), weeks: 6, items: rows.map(({ startDate, endDate, ...e }) => ({ ...e, start: day(startDate!), end: day(endDate!) })), more: total - rows.length };
  },

  // The next 20 working days: what is booked, and when somebody is away.
  async workload({ user }: Waiting) {
    const days = Array.from({ length: 28 }, (_, i) => day(inDays(i))).filter(isWeekday);
    const colleagues = { AND: [peopleScope(user), { customerId: null }] };
    const [people, booked, away] = await Promise.all([
      prisma.user.findMany({ where: colleagues, select: { id: true, name: true, role: { select: { permissions: true } } } }),
      prisma.engagement.findMany({ where: { AND: [await engagementScope(user), dated, { startDate: { lte: inDays(28) }, endDate: { gte: new Date(days[0]!) } }] }, select: { startDate: true, endDate: true, members: { where: { role: { in: WRITING_ROLES } }, select: { userId: true } } } }),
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
    const colleagues = { AND: [peopleScope(user), { customerId: null }] };
    const [from, until] = [day(new Date()), day(inDays(30))];
    const coming = (await awayOf(colleagues)).filter((a) => a.end >= from && a.start <= until);
    const people = await prisma.user.findMany({ where: { id: { in: coming.map((a) => a.personId) } }, select: { id: true, name: true } });
    // The same one can be there twice: added by hand, and from another system.
    return people.flatMap((person) => joinAway(coming.filter((a) => a.personId === person.id)).map((a) => ({ person, ...a }))).sort((a, b) => (a.start < b.start ? -1 : 1)).slice(0, 8);
  },

  async reports({ user }: Waiting) {
    const rows = await prisma.reportVersion.findMany({ where: { kind: "delivery", engagement: await engagementScope(user) }, orderBy: { createdAt: "desc" }, take: LIST, select: { id: true, number: true, versionLabel: true, createdAt: true, engagement: { select: { id: true, code: true, title: true } } } });
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  },

  // What happened lately where this person works: their engagements in full;
  // for owners, the remediation story of findings on their systems.
  async activity({ user, viewAll, myEngagements }: Waiting) {
    const owned = await ownedSystemIds(user);
    const forOwners = { action: { in: [...OWNER_VISIBLE_ACTIONS] as string[] }, ...(await aboutSeen(user)) } satisfies Prisma.ActivityEventWhereInput;
    const events = await prisma.activityEvent.findMany({
      where: {
        actorId: { not: user.id },
        OR: viewAll
          ? [{ engagement: { is: wall(user) } }, { engagementId: null, system: { is: wall(user) } }]
          : [
              ...(myEngagements.length ? [{ engagementId: { in: myEngagements } }] : []),
              ...(isContact(user) ? [{ engagement: await engagementScope(user), ...forOwners }] : owned.length ? [{ systemId: { in: owned }, ...forOwners }] : []),
            ],
        createdAt: { gt: inDays(-30) },
      },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: { actor: { select: { id: true, name: true, kind: true } }, engagement: { select: { id: true, code: true } }, system: { select: { id: true, name: true } }, finding: { select: { id: true, number: true, title: true, releasedAt: true } } },
    });
    return (
      events
        // Owners never learn about unreleased work or internal discussion through the feed.
        .filter((e) => myEngagements.includes(e.engagementId ?? "") || viewAll || ((!e.finding || e.finding.releasedAt) && (e.action !== "commented" || (e.metadata as { visibility?: string })?.visibility === "shared")))
        .map((e) => ({
          id: e.id,
          action: e.action,
          label: ACTIVITY[e.action as ActivityAction]?.label ?? e.action,
          icon: ACTIVITY[e.action as ActivityAction]?.icon ?? "activity",
          createdAt: e.createdAt.toISOString(),
          actor: e.actor,
          engagement: e.engagement,
          system: e.engagement ? null : e.system,
          finding: e.finding ? { id: e.finding.id, ref: e.finding.number ? findingRef(e.finding.number) : null, title: e.finding.title } : null,
        }))
    );
  },

  note: async ({ user }: Waiting) => (await prisma.dashboard.findUnique({ where: { userId: user.id }, select: { note: true } }))?.note ?? "",
} satisfies Record<OwnWidgetId, (w: Waiting) => Promise<unknown>>;

export type WidgetData = { [K in OwnWidgetId]: Awaited<ReturnType<(typeof load)[K]>> };

export async function loadWidgets(w: Waiting, ids: OwnWidgetId[]): Promise<Partial<WidgetData>> {
  return Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await load[id](w)])));
}
