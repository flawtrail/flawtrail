import { OPEN_ENGAGEMENTS, layoutCookie, pluginWidget, type DashboardReader } from "@flawtrail/core";
import { demoOn, and, count, everything, type Order, type Where } from "@flawtrail/db";
import type { H3Event } from "h3";
import type { SessionUser } from "./auth";
import { inventoriesOf } from "./inventory/widgets";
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

  const memberOf = await db.EngagementMember.where((e) => and(e.userId.eq(user.id), e.engagement.some(teamScope(user)))).select("engagementId", "role").all();
  const on = (...roles: string[]) => memberOf.filter((m) => !roles.length || roles.includes(m.role)).map((m) => m.engagementId);
  const myEngagements = on();
  const openEng: Where<"Engagement"> = (e) => e.status.in(OPEN_ENGAGEMENTS);

  // Whatever a queue asks for, only from what they can see.
  const seen = await findingScope(user);
  const mine: Where<"Finding"> = (f) => and(fixScope(user)(f), f.status.in(OPEN_REMEDIATION));
  const inOpen: Where<"Finding"> = (f) => f.engagement.some(openEng);
  const where = {
    triage: tester && ((f) => and(f.state.eq("triage"), f.engagementId.in(on("lead", "tester")), inOpen(f))),
    review: reviewer && ((f) => and(f.state.eq("in_review"), viewAll && can(user, "engagements.manage") ? everything() : f.engagementId.in(on("lead", "reviewer")), inOpen(f))),
    changes: tester && ((f) => and(f.state.eq("changes_requested"), f.assigneeId.eq(user.id), viewAll ? everything() : f.engagementId.in(myEngagements), inOpen(f))),
    retests: retester && ((f) => and(f.status.eq("ready_for_retest"), viewAll ? everything() : f.engagementId.in(on("lead", "tester", "reviewer")))),
    mine: remediator && mine,
    overdue: remediator && ((f) => and(mine(f), f.dueAt.lt(new Date()))),
    dueSoon: remediator && ((f) => and(mine(f), f.dueAt.gte(new Date()), f.dueAt.lt(inDays(14)))),
    released: remediator && ((f) => and(fixScope(user)(f), f.releasedAt.gt(inDays(-14)))),
    expiring: remediator && ((f) => and(fixScope(user)(f), f.status.eq("risk_accepted"), f.riskUntil.lt(inDays(30)))),
  } satisfies Record<string, Where<"Finding"> | false>;
  type Queue = keyof typeof where;
  // Tests people ask for, that wait for the security team and not for an answer.
  const forTeam: Where<"TestRequest"> = (t) => and(asksToDecide(user)(t), t.state.eq("waiting"));

  const size = (queue: Queue) => (where[queue] ? count(db.Finding.where(seen).where(where[queue])) : 0);
  const counts = once(async () => {
    const [triage, review, changes, retests, open, overdue, expiring, inbox, requests, asks, askedBack] = await Promise.all([
      size("triage"),
      size("review"),
      size("changes"),
      size("retests"),
      size("mine"),
      size("overdue"),
      size("expiring"),
      maySortInbox(user) ? count(db.InboxItem.where(inboxScope(user)).where({ state: "waiting" })) : 0,
      countRequests(user),
      decidesAsks(user) ? count(db.TestRequest.where(forTeam)) : 0,
      // A question back about what they asked for.
      count(db.TestRequest.where(asksFollowed(user)).where({ askedById: user.id, state: "question" })),
    ]);
    return { triage, review, changes, retests, mine: open, overdue, expiring, inbox, requests, asks, askedBack };
  });

  /** Findings as a list shows them: in full where they are on the team, and as they were released elsewhere. */
  const findings = async (asked: Where<"Finding">, order: Order<"Finding">, take = 8) => {
    const rows = await withNames(await db.Finding.where(seen).where(asked).orderBy(order).limit(take).with(findingListSelect).all());
    return rows.map((f) => findingListItem(f, viewAll || myEngagements.includes(f.engagement.id) ? "full" : "released"));
  };
  const queue = async (name: Queue, order: Order<"Finding">) => (where[name] ? findings(where[name], order) : []);

  /** The open engagements they are on, the first to end first. */
  const engagements = once(async () => {
    const rows = await db.Engagement.where((e) => and(e.id.in(myEngagements), openEng(e))).orderBy((e) => e.endDate.asc({ nulls: "last" })).with(engagementListSelect).all();
    const tallies = await findingTallies(rows.map((e) => e.id));
    return rows.map((e) => engagementListItem(e, tallies.get(e.id)!, user));
  });

  /** What agents want a plugin to do, and only with their yes. */
  const requests = async (take = 8) => ((await counts()).requests ? listRequests(user, { take }) : []);

  /** Tests people ask for, the longest wait first. */
  const asks = async (take = 8) => ((await counts()).asks ? askList(user, await db.TestRequest.where(forTeam).orderBy((t) => t.sentAt.asc()).limit(take).with(askSelect).all()) : []);

  /** The asset inventories they see something in. */
  const inventories = once(() => inventoriesOf(user));

  return { requests, asks, user, viewAll, tester, reviewer, remediator, myEngagements, seen, counts, count: size, findings, queue, engagements, inventories };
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
  if (!demoOn()) return (await db.Dashboard.where({ userId: user.id }).select("layout").first())?.layout;
  // In a demo the person is everybody's, so their browser keeps it.
  try {
    return JSON.parse(getCookie(event, layoutCookie(user.id)) ?? "null");
  } catch {
    return null;
  }
}
