import type { H3Event } from "h3";
import { isTesterRole, type AwayKind } from "@flawtrail/core";
import { always, type Where } from "@flawtrail/db";

// When people are away: on holiday, at a conference or in training, and only
// where an administrator turned it on. Everyone keeps their own, or a plugin
// brings it from another system (plugins/calls.ts). Whoever may look people up
// sees it while planning (planning.get.ts), and so can a plugin with the
// permission for it.

/** Whose time away a request is about: one's own, or somebody else's for whoever manages people. `offered` when they can have any. */
export async function awayPerson(event: H3Event, id?: string) {
  const user = await requireUser(event);
  if (id && id !== user.id && !can(user, "users.manage")) throw sayError(403, "away.notYours");
  const [person, { timeAway }] = await Promise.all([
    db.User.where({ id: id || user.id, kind: "human" }).select("id", "name", "isActive").include("role", (r) => always(r.select("permissions"))).first(),
    orgSettings(),
  ]);
  if (!person) throw sayError(404, "missing.person");
  return { user, person, offered: timeAway && person.isActive && isTesterRole(person.role) };
}

/** When these people are away, the first one first. Nothing while the organisation doesn't use it. */
export async function awayOf(people: Where<"User">) {
  if (!(await orgSettings()).timeAway) return [];
  const all = await db.TimeAway.where((t) => t.user.some(people))
    .orderBy([(t) => t.startDate.asc(), (t) => t.id.asc()])
    .include("plugin", (p) => p.select("id").include("account", (u) => always(u.select("name"))))
    .all();
  return all.map((a) => ({ id: a.id, personId: a.userId, kind: a.kind as AwayKind, name: a.name, start: a.startDate, end: a.endDate, /** The plugin that keeps it up to date. */ from: a.plugin?.account.name ?? null }));
}
