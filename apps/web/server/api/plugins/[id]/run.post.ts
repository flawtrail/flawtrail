import { z } from "zod";
import { activePlugin } from "../../../utils/plugins/active";
import { canRead, isAt, isFor, mayAct, openPlace, placeInput, placeName } from "../../../utils/plugins/place";
import { pluginHttpError, runPlugin } from "../../../utils/plugins/run";

// Someone presses a plugin's button, opens a page with one of its panels or
// widgets, or uses one of its screens. It runs with their rights, never more.
const id = z.string().min(1).max(64).nullish();
const body = z.object({
  kind: z.enum(["action", "panel", "widget", "call"]),
  name: z.string().max(40),
  engagementId: id,
  findingId: id,
  assetId: id,
  /** It comes from one of the plugin's screens in Settings. */
  settings: z.boolean().optional(),
  /** What the plugin's own screen sends. */
  input: z.json().optional(),
});

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const plugin = await activePlugin(param(event));
  if (!plugin) notFound("That plugin");
  await throttle(event, `plugin-run:${user.id}`, { limit: 240, windowMs: 60_000, lockMs: 30_000 });
  const b = await readValid(event, body);
  const place = await openPlace(user, b);
  // Only buttons are there: a panel would run whenever somebody opens the page.
  if (place.asset && b.kind !== "action") notFound("That button");
  const m = plugin.package.manifest;
  const where = placeName(place);
  const start = { person: user, event, name: b.name, input: placeInput(place) };

  const buttons = (ids: string[]) => m.actions.filter((a) => ids.includes(a.id) && isAt(m, a, place) && mayAct(a, place)).map((a) => a.id);
  if (b.kind === "panel") {
    const panel = m.panels.find((p) => p.id === b.name && p.place === where);
    if (!panel || !isFor(panel.audience, place)) notFound("That panel");
    if (!canRead(plugin, place)) return null;
    const r = await runPlugin(plugin, { ...start, kind: "panel" }).catch((e) => pluginHttpError(plugin, e));
    return r && { blocks: r.blocks, actions: buttons(r.actions) };
  }

  if (b.kind === "widget") {
    const widget = m.widgets.find((w) => w.id === b.name);
    if (!widget || where || !isFor(widget.audience, place)) notFound("That widget");
    const r = await runPlugin(plugin, { ...start, kind: "widget", input: {} }).catch((e) => pluginHttpError(plugin, e));
    return r && { ...r, actions: buttons(r.actions) };
  }

  if (b.kind === "call") {
    if (b.settings && !can(user, "plugins.manage")) deny("Your role doesn't allow managing plugins.");
    const screen = b.settings ? !where && m.views.some((v) => v.place === "settings") : m.views.some((v) => v.place === (where ?? "sidebar") && isFor(v.audience, place));
    if (!screen || !(m.calls.includes(b.name) || (b.settings && m.settingsCalls.includes(b.name)))) notFound("That screen");
    return { value: (await runPlugin(plugin, { ...start, kind: "call", input: { ...start.input, input: b.input ?? null } }).catch((e) => pluginHttpError(plugin, e))) ?? null };
  }

  const action = m.actions.find((a) => a.id === b.name && isAt(m, a, place));
  if (!action) notFound("That button");
  if (!mayAct(action, place)) deny("Your role doesn't allow this here.");
  if (!canRead(plugin, place)) throw createError({ statusCode: 409, statusMessage: `${m.name} only works with released findings.` });
  const r = await runPlugin(plugin, { ...start, kind: "action" }).catch((e) => pluginHttpError(plugin, e));
  const f = place.finding?.finding;
  await recordActivity(event, {
    actor: user,
    action: "used_plugin",
    entityType: f ? "finding" : where === "engagement" ? "engagement" : place.asset ? "inventory" : "plugin",
    entityId: f?.id ?? start.input.engagementId ?? place.asset?.id ?? m.id,
    engagementId: start.input.engagementId,
    findingId: f?.id,
    systemId: f?.systemId,
    metadata: { plugin: m.id, name: m.name, used: action.label, ...(f && { number: f.number, title: f.title }), ...(place.asset && { asset: place.asset.name }) },
  });
  return { message: r?.message ?? "", href: r?.href ?? "", review: r?.review ?? null };
});
