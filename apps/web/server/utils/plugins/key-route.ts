import type { H3Event } from "h3";
import { keySettings, type SettingDefinition } from "@flawtrail/plugin-kit";
import { CallError } from "@flawtrail/plugin-kit/bytes";
import type { SessionUser } from "../auth";
import { findPlugin, manifestOf, type Installed } from "./manage";

/** The keys in the address, for an administrator. `done` is what the audit log says about it. */
export async function requireKeys(event: H3Event): Promise<{ plugin: Installed; name: string; setting: SettingDefinition; done: { actor: SessionUser; entityType: "plugin"; entityId: string; metadata: { name: string; keys: string } } }> {
  const user = await requirePermission(event, "plugins.manage");
  const plugin = await findPlugin(param(event));
  if (!plugin) throw sayError(404, "plugin.gone");
  const { name } = manifestOf(plugin);
  const setting = keySettings(manifestOf(plugin)).find((s) => s.key === getRouterParam(event, "key"));
  if (!setting) throw sayError(404, "plugin.noKeys");
  return { plugin, name, setting, done: { actor: user, entityType: "plugin", entityId: plugin.id, metadata: { name, keys: setting.label } } };
}

/** What is wrong with a key, as an answer to whoever sent it. */
export const keyHttp = (e: unknown): never => {
  if (e instanceof CallError) throw createError({ statusCode: 400, statusMessage: e.message });
  throw e;
};
