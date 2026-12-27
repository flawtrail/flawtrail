import type { Prisma } from "@flawtrail/db";
import { activePlugins } from "../../utils/plugins/active";

// What the page /oauth/authorize says: which app asks, and what the person
// looking at it can give it. Looking changes nothing.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  await throttleKey(`oauth-page:${me.id}`, { limit: 120, windowMs: 10 * 60_000, lockMs: 60_000 });
  const at = event.path.indexOf("?");
  const read = readAuthorizeRequest(at < 0 ? "" : event.path.slice(at), requireOrigin());
  if (!read.ok) return { state: "wrong" as const, problem: read.problem, back: read.back && { to: read.back.to, address: addressOf(read.back.address) } };

  const { client, redirectUri, resource, readOnly, answer } = read.request;
  const app = { name: client.name, address: addressOf(redirectUri) };
  if (!(await mayConnect(me))) {
    // Only names they can see anyway.
    const ask = await prisma.user.findMany({ where: { AND: [peopleScope(me), { role: { permissions: { has: "agents.manage" } } }] }, orderBy: { name: "asc" }, take: 5, select: { name: true } });
    return { state: "may-not" as const, app, writes: can(me, "findings.write"), ask: ask.map((p) => p.name), back: answer({ error: "access_denied" }) };
  }
  const list = { orderBy: [{ startDate: { sort: "desc", nulls: "last" } }, { code: "desc" }], select: { id: true, code: true, title: true } } satisfies Prisma.EngagementFindManyArgs;
  const reach = await connectScope(me);
  const direct = mayWriteAs(me, read.request);
  const [engagements, keptAway, plugins] = await Promise.all([
    prisma.engagement.findMany({ ...list, where: reach, take: 500 }),
    // Theirs too: they should hear why it isn't there to choose, and can choose it for a tool that writes in their name.
    prisma.engagement.findMany({ ...list, where: { AND: [writeScope(me), { NOT: reach }] }, take: direct ? 500 : 20 }),
    activePlugins(),
  ]);
  return { state: "ask" as const, app, resource, readOnly, direct, needs: await askedFor(event, me), engagements, keptAway, withTools: plugins.filter((p) => p.agentTools && p.package.manifest.tools.length).map((p) => p.package.manifest.name).sort(), back: answer({ error: "access_denied" }) };
});

/** Null: a program on their own computer. */
const addressOf = (uri: string) => (isThisComputer(uri) ? null : new URL(uri).host);
