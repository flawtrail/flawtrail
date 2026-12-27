import type { H3Event } from "h3";
import { actionResult, toolInputSchema, toolName, type PluginTool, type ReviewResult, type ToolField, type ToolInput } from "@flawtrail/plugin-kit";
import { iconSource } from "@flawtrail/plugin-kit/icon";
import type { Prisma } from "@flawtrail/db";
import { AgentInputError, agentZodMessage } from "../agent-tools";
import type { SessionUser } from "../auth";
import { activePlugin, activePlugins, type ActivePlugin } from "./active";
import { aboutTool, mayAct, placeOfTool, type Place } from "./place";
import { PluginError, pluginHttpError, runPlugin } from "./run";

// What agents want a plugin to do that a person has to say yes to: send
// something to another system, or do what can't be undone. The person reads all
// of it, changes what they like, and it runs with exactly that, as them. They
// can start the same thing themselves, and then see the same window. That goes
// for tools that only write here too, when the plugin gave them a button.

const WAITING_MAX = 50;
/** Longer than any run takes. One that still says so was cut off, for example by a restart. */
const STUCK_MS = 10 * 60_000;
const DECIDED_SHOWN = 50;
/** How much of what it wants to send a list shows. */
const TEXT_SHOWN = 400;
const http = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage: statusMessage.slice(0, 300) });

// ── An agent asks ──

/** Puts it on people's list. The same agent asking the same about the same finding again puts the new text in place of the old. */
export async function askPerson(event: H3Event, agent: SessionUser, { plugin, tool }: { plugin: ActivePlugin; tool: PluginTool }, given: ToolInput, place: Place) {
  // The plugin fills in the rest, or says why it can't be done. Better now than when somebody reads it.
  const review = await askReview(event, agent, plugin, tool, given);
  const filled = toolInputSchema(tool).safeParse(fill(tool, given, review?.input));
  if (!filled.success) throw new AgentInputError(agentZodMessage(filled.error));
  const input = filled.data as ToolInput;
  const engagementId = place.engagement?.engagement.id ?? null;
  const findingId = place.finding?.finding.id ?? null;
  const same = { pluginId: plugin.id, tool: tool.id, askedById: agent.id, engagementId, findingId, state: "waiting" };
  const earlier = engagementId ? await prisma.pluginRequest.findFirst({ where: same, orderBy: { createdAt: "desc" }, select: { id: true } }) : null;
  const replaced = !!earlier && (await prisma.pluginRequest.updateMany({ where: { id: earlier.id, state: "waiting" }, data: { input: input as Prisma.InputJsonObject, answer: "", who: tool.who } })).count === 1;
  let id = earlier?.id ?? "";
  if (!replaced) {
    if ((await prisma.pluginRequest.count({ where: { askedById: agent.id, state: "waiting" } })) >= WAITING_MAX) throw http(409, `${WAITING_MAX} of your requests are waiting already. Wait until people have decided about some of them.`);
    id = (await prisma.pluginRequest.create({ data: { ...same, input: input as Prisma.InputJsonObject, who: tool.who }, select: { id: true } })).id;
    await recordActivity(event, { actor: agent, ...aboutTool("asked_plugin", plugin, tool, place, { request: id }) });
  }
  return {
    requestId: id,
    state: "waiting" as const,
    replaced,
    /** What the person who reads it is told as well. */
    ...(review?.notes.length && { notes: review.notes.map((n) => n.text) }),
    message: `Nothing has been done yet. ${replaced ? "This took the place of what you asked before. " : ""}A person reads it, may change it, and decides. list_my_requests tells you what came of it.`,
  };
}

const STATE = (state: string) => (state === "running" ? "waiting" : state) as "waiting" | "done" | "refused";

/** What an agent asked for, and what came of it. */
export async function requestsOf(agent: SessionUser, state?: "waiting" | "done" | "refused") {
  const rows = await prisma.pluginRequest.findMany({
    where: { askedById: agent.id, ...(state && { state: { in: state === "waiting" ? ["waiting", "running"] : [state] } }), OR: [{ engagementId: null }, { engagement: teamScope(agent) }] },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { decidedBy: { select: { name: true } } },
  });
  return rows.map((r) => ({
    requestId: r.id,
    tool: toolName(r.pluginId, r.tool),
    state: STATE(r.state),
    answer: r.state === "waiting" || r.state === "running" ? "" : r.answer,
    decidedBy: r.decidedBy?.name ?? null,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    askedAt: r.createdAt.toISOString(),
    /** For one that is done, as the person sent it. */
    input: r.input,
  }));
}

// ── People decide ──

/** Prisma filter: the requests this person can decide about. `mayAct` in place.ts says the same for one. */
export function requestScope(user: SessionUser): Prisma.PluginRequestWhereInput {
  return {
    plugin: { enabled: true },
    OR: [
      { who: "edit", engagement: { AND: [editScope(user), { pluginsExcluded: false }] } },
      { who: "remediate", engagement: { pluginsExcluded: false }, finding: remediateScope(user) },
      // About nothing in particular: whoever looks after the agent.
      ...(can(user, "findings.write") ? [{ engagementId: null, ...(can(user, "agents.manage") ? {} : { askedBy: { ownerId: user.id } }) }] : []),
    ],
  };
}

/** One that was cut off may have arrived all the same, so somebody has to look. */
const wakeStuck = () =>
  prisma.pluginRequest.updateMany({ where: { state: "running", updatedAt: { lt: new Date(Date.now() - STUCK_MS) } }, data: { state: "waiting", answer: "Flawtrail stopped while this was being done. Look whether it arrived before you do it again." } });

export const countRequests = (user: SessionUser): Promise<number> => prisma.pluginRequest.count({ where: { AND: [requestScope(user), { state: "waiting" }] } });

const about = {
  askedBy: { select: { name: true } },
  decidedBy: { select: { name: true } },
  engagement: { select: { id: true, code: true, title: true } },
  finding: { select: { id: true, number: true, title: true, severity: true, releasedAt: true } },
} satisfies Prisma.PluginRequestInclude;

/** For a few lines in a list: without the marks of headings and code, and without empty lines. */
const gist = (markdown: string) => markdown.replace(/^(?:#{1,6} +|`{3,}\w*$)/gm, "").replace(/\n\s*\n/g, "\n").trim();

/** Requests as a list shows them. */
export async function listRequests(user: SessionUser, o: { finding?: string; engagement?: string; decided?: boolean; take?: number } = {}) {
  const plugins = new Map((await activePlugins()).map((p) => [p.id, p]));
  if (!plugins.size) return [];
  await wakeStuck();
  const rows = await prisma.pluginRequest.findMany({
    where: { AND: [requestScope(user), { pluginId: { in: [...plugins.keys()] }, findingId: o.finding, engagementId: o.engagement, state: o.decided ? { in: ["done", "refused"] } : "waiting" }] },
    orderBy: o.decided ? { decidedAt: "desc" } : { createdAt: "asc" },
    take: o.take ?? (o.decided ? DECIDED_SHOWN : 200),
    include: about,
  });
  return rows.flatMap((r) => {
    const plugin = plugins.get(r.pluginId)!;
    const tool = plugin.package.manifest.tools.find((t) => t.id === r.tool);
    // Of an earlier version, which knew this tool.
    if (!tool) return [];
    const text = tool.input.find((f) => f.type === "text" && f.long) ?? tool.input.find((f) => f.type === "text");
    const words = gist(String((r.input as ToolInput)[text?.key ?? ""] ?? ""));
    return { id: r.id, title: tool.title, button: tool.button ?? "", text: words.length > TEXT_SHOWN ? `${words.slice(0, TEXT_SHOWN).trimEnd()}…` : words, plugin: originOf(plugin), askedBy: r.askedBy.name, askedAt: r.createdAt.toISOString(), state: STATE(r.state), answer: r.answer, decidedBy: r.decidedBy?.name ?? null, decidedAt: r.decidedAt?.toISOString() ?? null, engagement: r.engagement, finding: r.finding && { id: r.finding.id, title: r.finding.title } };
  });
}

const originOf = ({ id, repository, package: { manifest, iconSvg } }: ActivePlugin) => ({ id, repository, name: manifest.name, icon: manifest.icon, iconImage: iconSource(iconSvg) });

/** What a person reads before they say yes. */
export interface ToRead {
  /** null: they started it themselves. */
  id: string | null;
  /** Changes when the agent puts something else in its place. */
  version: string;
  plugin: ReturnType<typeof originOf>;
  tool: { id: string; title: string; button: string };
  askedBy: { name: string; at: string } | null;
  finding: { id: string; title: string } | null;
  engagement: { id: string; code: string; title: string } | null;
  fields: (ToolField & { value: ToolInput[string] | null })[];
  review: Pick<NonNullable<ReviewResult>, "notes" | "byHand"> | null;
  /** Evidence that no program can send: they copy or save each one and add it there. */
  files: { id: string; assetId: string; kind: string; name: string; width: number | null; height: number | null }[];
  /** What went wrong the last time. */
  problem: string;
  /** Why nobody can say yes right now, as the plugin puts it. A no is always possible. */
  blocked: string;
}

/** The fields that say what it is about aren't theirs to change: they are shown as links. */
const isPlace = (f: ToolField) => f.type === "finding" || f.type === "engagement";

const askReview = (event: H3Event, person: SessionUser, plugin: ActivePlugin, tool: PluginTool, input: ToolInput) =>
  runPlugin(plugin, { kind: "review", name: tool.id, input, person, event, level: "read" }).catch((e) => pluginHttpError(plugin, e));

/** What was given, with what the plugin makes of it. Never about something else, and only fields the tool has. */
const fill = (tool: PluginTool, given: ToolInput, filled: ToolInput = {}): ToolInput =>
  ({ ...given, ...Object.fromEntries(tool.input.flatMap((f) => (isPlace(f) || filled[f.key] === undefined ? [] : [[f.key, filled[f.key]]]))) });

/** `fresh`: a form that nobody has filled in yet. An agent's request is shown as it is. */
async function toRead(event: H3Event, user: SessionUser, plugin: ActivePlugin, tool: PluginTool, given: ToolInput, place: Place, fresh = false): Promise<Omit<ToRead, "id" | "version" | "askedBy" | "problem">> {
  let blocked = "";
  const review = await askReview(event, user, plugin, tool, given).catch((e) => {
    if (fresh || (e as { statusCode?: number }).statusCode !== 422) throw e;
    blocked = (e as { statusMessage: string }).statusMessage;
    return null;
  });
  const input = fresh ? fill(tool, given, review?.input) : given;
  const copy = review?.byHand && tool.input.find((f) => f.key === review.byHand!.copy);
  if (review?.byHand && copy?.type !== "text") throw http(422, `${plugin.package.manifest.name}: it wants a text copied that isn't there.`);
  const e = place.engagement?.engagement;
  const f = place.finding?.finding;
  return {
    plugin: originOf(plugin),
    tool: { id: tool.id, title: tool.title, button: review?.button ?? tool.button ?? "" },
    finding: f ? { id: f.id, title: f.title } : null,
    engagement: e ? { id: e.id, code: e.code, title: e.title } : null,
    fields: tool.input.filter((x) => !isPlace(x)).map((x) => ({ ...x, value: input[x.key] ?? null })),
    review: review ? { notes: review.notes, byHand: review.byHand } : null,
    files: await filesToAdd(plugin, place, review?.files ?? []),
    blocked,
  };
}

/** The files a plugin names, as far as it and whoever reads this may see them, in its order. One that somebody removed meanwhile is left out. */
async function filesToAdd(plugin: ActivePlugin, { finding }: Place, ids: string[]): Promise<ToRead["files"]> {
  if (!ids.length || !finding || !plugin.package.manifest.permissions.includes("read:evidence")) return [];
  const rows = await prisma.evidence.findMany({
    where: { id: { in: ids }, findingId: finding.finding.id, assetId: { not: null }, ...(!finding.canSeeInternal && { internal: false }) },
    select: { id: true, kind: true, caption: true, assetId: true, asset: { select: { originalName: true, width: true, height: true } } },
  });
  return rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)).map((r) => ({ id: r.id, assetId: r.assetId!, kind: r.kind, name: r.caption || r.asset!.originalName || "Without a name", width: r.asset!.width, height: r.asset!.height }));
}

/** The input with what the person made of it. What it is about stays. */
function changed(tool: PluginTool, before: ToolInput, given: Record<string, unknown>): ToolInput {
  const mine = Object.fromEntries(tool.input.flatMap((f): [string, unknown][] => {
    if (isPlace(f)) return before[f.key] === undefined ? [] : [[f.key, before[f.key]]];
    const value = given[f.key];
    return value === null || value === undefined || (f.optional && value === "") ? [] : [[f.key, value]];
  }));
  const r = toolInputSchema(tool).safeParse(mine);
  if (r.success) return r.data as ToolInput;
  const field = tool.input.find((f) => f.key === r.error.issues[0]?.path[0]);
  const why = field && mine[field.key] === undefined ? "Fill this in." : r.error.issues[0]!.message;
  throw createError({ statusCode: 400, statusMessage: field ? `${field.label}: ${why}` : agentZodMessage(r.error), data: { field: field?.key } });
}

async function openRequest(user: SessionUser, id: string) {
  await wakeStuck();
  const row = await prisma.pluginRequest.findFirst({ where: { AND: [{ id }, requestScope(user)] }, include: { askedBy: { select: { name: true } }, decidedBy: { select: { name: true } } } });
  const plugin = row && (await activePlugin(row.pluginId));
  const tool = plugin?.package.manifest.tools.find((t) => t.id === row!.tool && t.level === "ask");
  if (!row || !plugin || !tool) notFound("That request");
  if (row.state === "running") throw http(409, "Somebody is doing this right now.");
  if (row.state !== "waiting") throw http(409, `${row.decidedBy?.name ?? "Somebody"} ${row.state === "done" ? "said yes to this" : "said no to this"} already.`);
  const input = row.input as ToolInput;
  const place = await placeOfTool(user, plugin, tool, input);
  if (row.engagementId && !mayAct(tool, place)) deny("Your role doesn't allow this here.");
  return { row, plugin, tool, input, place };
}

export async function readRequest(event: H3Event, user: SessionUser, id: string): Promise<ToRead> {
  const { row, plugin, tool, input, place } = await openRequest(user, id);
  return { id, version: row.updatedAt.toISOString(), askedBy: { name: row.askedBy.name, at: row.createdAt.toISOString() }, problem: row.answer, ...(await toRead(event, user, plugin, tool, input, place)) };
}

/** What the plugin says once it is done, like a button does. */
const outcome = (result: unknown) => {
  const r = actionResult.safeParse(result);
  return { message: r.data?.message ?? "", href: r.data?.href ?? "" };
};

/** A yes, to exactly what the person has in front of them. */
export async function approveRequest(event: H3Event, user: SessionUser, id: string, version: string, given: Record<string, unknown>) {
  const { row, plugin, tool, input: before, place } = await openRequest(user, id);
  const input = changed(tool, before, given);
  // Only one person gets through, and only with the text they were shown.
  const mine = await prisma.pluginRequest.updateMany({ where: { id, state: "waiting", updatedAt: new Date(version) }, data: { state: "running", input: input as Prisma.InputJsonObject, answer: "" } });
  if (!mine.count) throw http(409, "The agent changed this while you were reading it. Close it and look at it again.");
  let done: ReturnType<typeof outcome>;
  try {
    done = outcome(await runPlugin(plugin, { kind: "tool", name: tool.id, input, person: user, event, level: "ask" }));
  } catch (e) {
    await prisma.pluginRequest.updateMany({ where: { id, state: "running" }, data: { state: "waiting", answer: e instanceof PluginError ? e.message.slice(0, 1000) : "Something went wrong in Flawtrail. Its log has the details." } });
    return pluginHttpError(plugin, e);
  }
  await prisma.pluginRequest.update({ where: { id }, data: { state: "done", answer: done.message, decidedById: user.id, decidedAt: new Date() } });
  await recordActivity(event, { actor: user, ...aboutTool("used_plugin", plugin, tool, place, { askedBy: row.askedBy.name, request: id }) });
  return done;
}

/** A no. The agent reads the note. */
export async function refuseRequest(event: H3Event, user: SessionUser, id: string, note: string) {
  const { row, plugin, tool, place } = await openRequest(user, id);
  const mine = await prisma.pluginRequest.updateMany({ where: { id, state: "waiting" }, data: { state: "refused", answer: note, decidedById: user.id, decidedAt: new Date() } });
  if (!mine.count) throw http(409, "Somebody else decided about this just now.");
  await recordActivity(event, { actor: user, ...aboutTool("refused_plugin", plugin, tool, place, { askedBy: row.askedBy.name, request: id }) });
}

// ── They start it themselves ──

async function openTool(user: SessionUser, pluginId: string, toolId: string, given: Record<string, unknown>) {
  const plugin = await activePlugin(pluginId);
  const tool = plugin?.package.manifest.tools.find((t) => t.id === toolId && (t.level === "ask" || t.button));
  if (!plugin || !tool) notFound("That tool");
  // A form can start empty; what it is about can't be missing.
  const about = Object.fromEntries(tool.input.filter(isPlace).flatMap((f) => (typeof given[f.key] === "string" ? [[f.key, String(given[f.key]).slice(0, 64)]] : [])));
  if (tool.input.some((f) => isPlace(f) && !f.optional && !about[f.key])) throw http(400, "It has to be about something.");
  const place = await placeOfTool(user, plugin, tool, about);
  if (!mayAct(tool, place)) deny("Your role doesn't allow this here.");
  return { plugin, tool, place, about };
}

export async function readTool(event: H3Event, user: SessionUser, pluginId: string, toolId: string, given: Record<string, unknown>): Promise<ToRead> {
  const { plugin, tool, place, about } = await openTool(user, pluginId, toolId, given);
  // Only what the tool knows; whether it is all there is asked when they send it.
  const input = { ...Object.fromEntries(tool.input.flatMap((f) => (given[f.key] === undefined ? [] : [[f.key, given[f.key]]]))), ...about } as ToolInput;
  return { id: null, version: "", askedBy: null, problem: "", ...(await toRead(event, user, plugin, tool, input, place, true)) };
}

export async function runTool(event: H3Event, user: SessionUser, pluginId: string, toolId: string, given: Record<string, unknown>) {
  const { plugin, tool, place, about } = await openTool(user, pluginId, toolId, given);
  const input = changed(tool, about, given);
  const done = outcome(await runPlugin(plugin, { kind: "tool", name: tool.id, input, person: user, event, level: tool.level }).catch((e) => pluginHttpError(plugin, e)));
  await recordActivity(event, { actor: user, ...aboutTool("used_plugin", plugin, tool, place) });
  return done;
}

