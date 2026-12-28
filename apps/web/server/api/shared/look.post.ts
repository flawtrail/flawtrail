import { z } from "zod";
import { pdfIsProtected } from "@flawtrail/core";
import { there } from "@flawtrail/db";

// Public: whether a link to a report works, before the page asks for its password.
// Nothing about the report, and the same answer for a link that ended and one that never was.
const body = z.object({ token: z.string().max(100) });

export default defineEventHandler(async (event) => {
  await throttle(event, "shared-look", { limit: 60, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const { token } = await readValid(event, body);
  const link = await workingLink(token);
  if (!link) return { works: false as const };
  const [org, engagement] = await Promise.all([orgSettings(), db.Engagement.where({ id: link.version.engagementId }).select("pdfProtected").first().then(there)]);
  return { works: true as const, until: linkForTeam(link, org).endsAt, pdfPassword: pdfIsProtected(org.pdfPasswords, engagement.pdfProtected) };
});
