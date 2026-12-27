import { AWAY_KIND_KEYS, AWAY_MAX, AWAY_NAME_MAX, awayProblem } from "@flawtrail/core";
import { z } from "zod";

const body = z.object({ person: z.string().max(64).optional(), kind: z.enum(AWAY_KIND_KEYS), name: z.string().trim().max(AWAY_NAME_MAX).default(""), start: z.iso.date(), end: z.iso.date() });

export default defineEventHandler(async (event) => {
  await requireUser(event);
  const { person: whose, ...away } = await readValid(event, body);
  const { kind, name, start, end } = away;
  const { user, person, offered } = await awayPerson(event, whose);
  if (!offered) throw sayError(409, "away.off");
  const problem = awayProblem(away);
  if (problem) throw sayError(400, `away.${problem}`);
  // Yesterday here can still be today for somebody further west.
  if (Date.parse(end) < Date.now() - 2 * 86_400_000) throw sayError(400, "away.over");
  const before = await awayOf({ id: person.id });
  if (before.length >= AWAY_MAX) throw sayError(409, "away.tooMany");
  if (before.some((a) => a.kind === kind && a.name === name && a.start <= end && a.end >= start)) throw sayError(409, "away.thereAlready");
  const { id } = await prisma.timeAway.create({ data: { userId: person.id, kind, name, startDate: new Date(start), endDate: new Date(end) } });
  // Not what or when: the audit log is kept, and this isn't.
  await recordActivity(event, { actor: user, action: "updated_time_away", entityType: "user", entityId: person.id });
  return { id };
});
