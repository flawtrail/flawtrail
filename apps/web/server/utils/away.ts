import type { H3Event } from "h3";
import { isTesterRole, type AwayKind } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";

// When people are away: on holiday, at a conference or in training, and only
// where an administrator turned it on. Everyone keeps their own, or a plugin
// brings it from another system (plugins/calls.ts). Whoever may look people up
// sees it while planning (planning.get.ts), and so can a plugin with the
// permission for it.

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Whose time away a request is about: one's own, or somebody else's for whoever manages people. `offered` when they can have any. */
export async function awayPerson(event: H3Event, id?: string) {
  const user = await requireUser(event);
  if (id && id !== user.id && !can(user, "users.manage")) deny("Only an administrator can see or change when somebody else is away.");
  const [person, { timeAway }] = await Promise.all([
    prisma.user.findFirst({ where: { id: id || user.id, kind: "human" }, select: { id: true, name: true, isActive: true, role: { select: { permissions: true } } } }),
    orgSettings(),
  ]);
  if (!person) notFound("That person");
  return { user, person, offered: timeAway && person.isActive && isTesterRole(person.role) };
}

/** When these people are away, the first one first. Nothing while the organisation doesn't use it. */
export async function awayOf(people: Prisma.UserWhereInput) {
  if (!(await orgSettings()).timeAway) return [];
  const all = await prisma.timeAway.findMany({ where: { user: people }, orderBy: [{ startDate: "asc" }, { id: "asc" }], include: { plugin: { select: { account: { select: { name: true } } } } } });
  return all.map((a) => ({ id: a.id, personId: a.userId, kind: a.kind as AwayKind, name: a.name, start: day(a.startDate), end: day(a.endDate), /** The plugin that keeps it up to date. */ from: a.plugin?.account.name ?? null }));
}
