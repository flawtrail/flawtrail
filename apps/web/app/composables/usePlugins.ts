import type { ActionResult } from "@flawtrail/plugin-kit";
import type { InternalApi } from "nitropack/types";
import { toast, type MenuEntry } from "@flawtrail/ui";

// What plugins add to the pages of whoever is signed in, and how to use it.
// The server checks every use again; this only decides what to show.

export type PluginUi = InternalApi["/api/plugins/ui"]["get"][number];
export type PluginAction = PluginUi["actions"][number];
export type PluginPlace = { customerId?: string; engagementId?: string; findingId?: string; assetId?: string; settings?: boolean };
/** The column a plugin's screen is in, in pixels. */
export type PluginFrame = { gutter: number; width: number; top: number };
type ActionPlace = PluginAction["places"][number];

export function usePlugins() {
  const plugins = useState<PluginUi[]>("plugins", () => []);
  const loadedFor = useState<string | null>("plugins-for", () => null);
  const { user } = useMe();

  /** Fetched once for each person; again after an administrator changed something. Says whether it knows them. */
  async function load(force = false) {
    const id = user.value?.id ?? null;
    if (!force && loadedFor.value === id) return true;
    const headers = import.meta.server ? useRequestHeaders(["cookie"]) : undefined;
    // The rest of the page works without plugins, and the next one asks again.
    const found = id ? await $fetch<PluginUi[]>("/api/plugins/ui", { headers }).catch(() => null) : [];
    if (!found) return false;
    plugins.value = found;
    loadedFor.value = id;
    return true;
  }

  const views = (place: PluginUi["views"][number]["place"], full = true) =>
    plugins.value.flatMap((plugin) => plugin.views.filter((v) => v.place === place && (full || v.audience === "everyone")).map((view) => ({ plugin, view })));
  const panels = (place: PluginUi["panels"][number]["place"], full = true) =>
    plugins.value.flatMap((plugin) => plugin.panels.filter((p) => p.place === place && (full || p.audience === "everyone")).map((panel) => ({ plugin, panel })));

  return { plugins, load, views, panels };
}

export const runPlugin = <T>(plugin: string, kind: "action" | "panel" | "widget" | "call", name: string, place: PluginPlace, input?: unknown) =>
  api<T>(`/api/plugins/${plugin}/run`, { method: "POST", body: { kind, name, ...place, input }, quiet: true });

// ── Buttons ──

export interface Press {
  plugin: Pick<PluginUi, "id" | "name" | "repository">;
  action: PluginAction;
  place: PluginPlace;
  /** Afterwards, to show what the plugin changed. */
  done?: () => unknown;
}
/** The button that waits for a yes (PluginConfirm.vue). Only ever set in the browser. */
export const pluginToConfirm = shallowRef<Press | null>(null);

export function pressPlugin(p: Press): Promise<void> {
  if (!p.action.confirm) return runPress(p);
  pluginToConfirm.value = p;
  return Promise.resolve();
}

export async function runPress({ plugin, action, place, done }: Press): Promise<void> {
  const id = toast.loading(`${action.label}…`, { description: plugin.name });
  try {
    const r = await runPlugin<{ message: string; href: string; review: NonNullable<ActionResult>["review"] | null }>(plugin.id, "action", action.id, place);
    toast.dismiss(id);
    if (r.review) return void (await readFirst("request" in r.review ? r.review : { plugin: plugin.id, ...r.review }).then((decided) => decided && done?.()));
    toast.success(r.message || "Done", { description: plugin.name, action: r.href ? { label: "Open", onClick: () => openPluginLink(r.href) } : undefined });
    await done?.();
  } catch (e) {
    toast.dismiss(id);
    toast.error(errorMessage(e), { description: plugin.name });
  }
}

/** A page in Flawtrail, or an address the person just chose to open. */
export function openPluginLink(href: string) {
  if (isInternal(href)) void navigateTo(href);
  else window.open(href, "_blank", "noopener,noreferrer");
}
export const isInternal = (href: string) => /^\/(?![/\\])/.test(href);

/** Every plugin's buttons for a place, as menu entries under one heading. */
export function pluginMenu(plugins: PluginUi[], where: ActionPlace, place: PluginPlace, o: { can: (a: PluginAction) => boolean; released?: boolean; done?: () => unknown; /** Something has to be asked first. */ press?: (p: Press) => unknown }): MenuEntry[] {
  return plugins
    .filter((p) => o.released !== false || p.drafts)
    .flatMap((plugin) => plugin.actions.filter((a) => a.places.includes(where) && o.can(a)).map((action) => ({ label: action.label, icon: action.icon, image: plugin.iconImage || undefined, onSelect: () => void (o.press ?? pressPlugin)({ plugin, action, place, done: o.done }) })));
}
