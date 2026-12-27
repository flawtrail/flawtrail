import { OPEN_ENGAGEMENTS, layoutCookie, pluginWidget, type DashboardReader } from "@flawtrail/core";
import { demoOn, type Prisma } from "@flawtrail/db";
import type { H3Event } from "h3";
import type { SessionUser } from "./auth";
import { activePlugins } from "./plugins/active";
import { onTeam } from "./plugins/place";
import { countRequests, listRequests } from "./plugins/requests";

// What waits for somebody: for testers changes and retests, for reviewers what
// is in QA, for whoever sorts it the inbox, for owners their findings and risk
// acceptances. The menu has the numbers (home.get.ts?counts=1), the widgets of
// the home page the lists (dashboard.ts), and both ask the same questions.

const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);
/** Asked once, however many widgets need it. */
const once = <T>(ask: () => Promise<T>) => {
  let answer: Promise<T> | undefined;
  return () => (answer ??= ask());
};

export async function waitingFor(user: SessionUser) {
  const viewAll = can(user, "engagements.view_all");
  const tester = can(user, "findings.write");
  const reviewer = can(user, "findings.review");
  const retester = can(user, "retests.perform");
  const remediator = can(user, "remediation.manage");

  const memberOf = await prisma.engagementMember.findMany({ where: { userId: user.id, engagement: teamScope(user) }, select: { engagementId: true, role: true } });
  const on = (...roles: string[]) => memberOf.filter((m) => !roles.length || roles.includes(m.role)).map((m) => m.engagementId);
  const myEngagements = on();
  const openEng = { status: { in: OPEN_ENGAGEMENTS } };

  // Whatever a queue asks for, only from what they can see.
  const seen = await findingScope(user);
  const mine = { AND: [fixScope(user), { status: { in: OPEN_REMEDIATION } }] } satisfies Prisma.FindingWhereInput;
  const where = {
    triage: tester && { state: "triage", engagementId: { in: on("lead", "tester") }, engagement: openEng },
    review: reviewer && { state: "in_review", engagementId: { in: viewAll && can(user, "engagements.manage") ? undefined : on("lead", "reviewer") }, engagement: openEng },
    changes: tester && { state: "changes_requested", assigneeId: user.id, ...(viewAll ? {} : { engagementId: { in: myEngagements } }), engagement: openEng },
    retests: retester && { status: "ready_for_retest", ...(viewAll ? {} : { engagementId: { in: on("lead", "tester", "reviewer") } }) },
    mine: remediator && mine,
    overdue: remediator && { AND: [mine, { dueAt: { lt: new Date() } }] },
    dueSoon: remediator && { AND: [mine, { dueAt: { gte: new Date(), lt: inDays(14) } }] },
    released: remediator && { AND: [fixScope(user), { releasedAt: { gt: inDays(-14) } }] },
    expiring: remediator && { AND: [fixScope(user), { status: "risk_accepted", riskUntil: { lt: inDays(30) } }] },
  } satisfies Record<string, Prisma.FindingWhereInput | false>;
  type Queue = keyof typeof where;
  // Tests people ask for, that wait for the security team and not for an answer.
  const forTeam: Prisma.TestRequestWhereInput = { AND: [asksToDecide(user), { state: "waiting" }] };

  const count = (queue: Queue) => (where[queue] ? prisma.finding.count({ where: { AND: [seen, where[queue]] } }) : 0);
  const counts = once(async () => {
    const [triage, review, changes, retests, open, overdue, expiring, inbox, requests, asks, askedBack] = await Promise.all([
      count("triage"),
      count("review"),
      count("changes"),
      count("retests"),
      count("mine"),
      count("overdue"),
      count("expiring"),
      maySortInbox(user) ? prisma.inboxItem.count({ where: { AND: [inboxScope(user), { state: "waiting" }] } }) : 0,
      countRequests(user),
      decidesAsks(user) ? prisma.testRequest.count({ where: forTeam }) : 0,
      // A question back about what they asked for.
      prisma.testRequest.count({ where: { AND: [asksFollowed(user), { askedById: user.id, state: "question" }] } }),
    ]);
    return { triage, review, changes, retests, mine: open, overdue, expiring, inbox, requests, asks, askedBack };
  });

  /** Findings as a list shows them: in full where they are on the team, and as they were released elsewhere. */
  const findings = async (asked: Prisma.FindingWhereInput, orderBy: Prisma.FindingOrderByWithRelationInput, take = 8) => {
    const rows = await prisma.finding.findMany({ where: { AND: [seen, asked] }, select: findingListSelect, orderBy, take });
    return rows.map((f) => findingListItem(f, viewAll || myEngagements.includes(f.engagement.id) ? "full" : "released"));
  };
  const queue = async (name: Queue, orderBy: Prisma.FindingOrderByWithRelationInput) => (where[name] ? findings(where[name], orderBy) : []);

  /** The open engagements they are on, the first to end first. */
  const engagements = once(async () => {
    const rows = await prisma.engagement.findMany({ where: { id: { in: myEngagements }, ...openEng }, select: engagementListSelect, orderBy: [{ endDate: { sort: "asc", nulls: "last" } }] });
    const tallies = await findingTallies(rows.map((e) => e.id));
    return rows.map((e) => engagementListItem(e, tallies.get(e.id)!, user));
  });

  /** What agents want a plugin to do, and only with their yes. */
  const requests = async (take = 8) => ((await counts()).requests ? listRequests(user, { take }) : []);

  /** Tests people ask for, the longest wait first. */
  const asks = async (take = 8) => ((await counts()).asks ? askList(user, await prisma.testRequest.findMany({ where: forTeam, orderBy: { sentAt: "asc" }, take, select: askSelect })) : []);

  return { requests, asks, user, viewAll, tester, reviewer, remediator, myEngagements, seen, counts, count, findings, queue, engagements };
}
export type Waiting = Awaited<ReturnType<typeof waitingFor>>;

/** Whoever looks at the home page, as far as it decides what there is for them. */
export async function dashboardReader({ user, remediator, counts, count }: Waiting): Promise<DashboardReader> {
  const [{ timeAway }, plugins, waiting, released, owned] = await Promise.all([orgSettings(), activePlugins(), counts(), count("released"), remediator ? ownedSystemIds(user) : []]);
  return {
    permissions: user.permissions,
    outside: user.outside,
    fixes: remediator && (waiting.mine + waiting.expiring + released > 0 || owned.length > 0),
    away: timeAway,
    plugins: plugins.flatMap(({ id, package: { manifest } }) => manifest.widgets.filter((w) => w.audience === "everyone" || onTeam(user)).map(({ id: widget, column, standard }) => ({ id: pluginWidget(id, widget), column, standard }))),
    demo: demoOn(),
  };
}

/** The layout they made for themselves, as it was kept. */
export async function keptLayout(event: H3Event, user: SessionUser): Promise<unknown> {
  if (!demoOn()) return (await prisma.dashboard.findUnique({ where: { userId: user.id }, select: { layout: true } }))?.layout;
  // In a demo the person is everybody's, so their browser keeps it.
  try {
    return JSON.parse(getCookie(event, layoutCookie(user.id)) ?? "null");
  } catch {
    return null;
  }
}
