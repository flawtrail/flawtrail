import { has, not } from "@flawtrail/db";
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
    const ask = await db.User.where(peopleScope(me)).where((u) => u.role.some((r) => has(r.permissions, "agents.manage"))).orderBy((u) => u.name.asc()).limit(5).select("name").all();
    return { state: "may-not" as const, app, writes: can(me, "findings.write"), ask: ask.map((p) => p.name), back: answer({ error: "access_denied" }) };
  }
  const list = db.Engagement.orderBy([(e) => e.startDate.desc({ nulls: "last" }), (e) => e.code.desc()]).select("id", "code", "title");
  const reach = await connectScope(me);
  const direct = mayWriteAs(me, read.request);
  const [engagements, keptAway, plugins] = await Promise.all([
    list.where(reach).limit(500).all(),
    // Theirs too: they should hear why it isn't there to choose, and can choose it for a tool that writes in their name.
    list.where(writeScope(me)).where((e) => not(reach(e))).limit(direct ? 500 : 20).all(),
    activePlugins(),
  ]);
  return { state: "ask" as const, app, resource, readOnly, direct, themes: mayGiveThemes(me), inventories: await inventoryChoices(me), needs: await askedFor(event, me), engagements, keptAway, withTools: plugins.filter((p) => p.agentTools && p.package.manifest.tools.length).map((p) => p.package.manifest.name).sort(), back: answer({ error: "access_denied" }) };
});

/** Null: a program on their own computer. */
const addressOf = (uri: string) => (isThisComputer(uri) ? null : new URL(uri).host);
