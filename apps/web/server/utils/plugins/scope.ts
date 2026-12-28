import { type ActivePlugin, activePlugins } from "./active";

/**
 * The plugins that can keep targets in the scope of an engagement up to date
 * just now. People can't change those targets. What a plugin left that is
 * turned off, or in an engagement it may not write in any more, is a target
 * like any other.
 */
export async function scopeKeepers(e: { status: string; pluginsExcluded: boolean }): Promise<Map<string, ActivePlugin>> {
  if (e.pluginsExcluded || NO_LONGER.has(e.status)) return new Map();
  return new Map((await activePlugins()).filter((p) => p.package.manifest.permissions.includes("write:scope")).map((p) => [p.id, p]));
}
/** That a plugin brought it, and hasn't let go of it. */
export const isKept = (t: { pluginId: string | null; letGo: boolean }) => !!t.pluginId && !t.letGo;
/** Where engagements.syncScope refuses. */
const NO_LONGER = new Set(["delivered", "closed", "cancelled"]);
