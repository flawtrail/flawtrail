import { z } from "zod";

// A single-use ticket for the collaboration websocket (/collab). Rooms:
// finding:<id> (the narrative fields) and report:<engagementId> (the report
// sections). The socket upgrade can't read the session, so access is decided
// here, asked again when the ticket is used, and every half minute after that.
const body = z.object({ room: z.string().max(80) });

export default defineEventHandler(async (event) => {
  await requireUser(event);
  const { room } = await readValid(event, body);
  const r = parseRoom(room);
  if (!r) throw createError({ statusCode: 400, statusMessage: "Unknown room." });
  let canEdit = false;
  let user;
  if (r.kind === "finding") {
    const a = await requireFinding(event, r.id);
    // Owners read what was released; who is writing right now is the team's.
    if (a.view !== "full") notFound("That finding");
    user = a.user;
    canEdit = a.canEdit;
  } else {
    const a = await requireEngagement(event, r.id, "full");
    user = a.user;
    canEdit = a.canWrite;
  }
  await throttle(event, `collab:${user.id}`, { limit: 120, windowMs: 60_000, lockMs: 30_000 });
  return { ticket: await mintCollabTicket({ room, sessionId: currentSessionId(event)! }), path: "/collab", canEdit };
});
