import type { H3Event } from "h3";
import { keySettings } from "@flawtrail/plugin-kit";
import { CallError } from "@flawtrail/plugin-kit/bytes";
import type { SessionUser } from "../auth";
import { openVersion } from "./active";
import { findPlugin, installedRow } from "./manage";

/**
 * The keys in the address, for an administrator. `done` is what the audit log
 * says about it. `used` is false for keys that the version in use has no
 * setting for, or when its file can't be read: they can only be saved.
 */
export async function requireKeys(event: H3Event): Promise<{ id: string; name: string; key: string; used: boolean; done: { actor: SessionUser; entityType: "plugin"; entityId: string; metadata: { name: string; keys: string } } }> {
  const user = await requirePermission(event, "plugins.manage");
  const plugin = await findPlugin(param(event));
  if (!plugin) throw sayError(404, "plugin.gone");
  const key = getRouterParam(event, "key") ?? "";
  const manifest = plugin.version && openVersion(plugin.version)?.manifest;
  const setting = manifest ? keySettings(manifest).find((s) => s.key === key) : undefined;
  if (!Object.hasOwn(plugin.keys as object, key)) throw sayError(404, "plugin.noKeys");
  const { name } = installedRow(plugin);
  return { id: plugin.id, name, key, used: !!setting, done: { actor: user, entityType: "plugin", entityId: plugin.id, metadata: { name, keys: setting?.label ?? key } } };
}

/** What is wrong with a key, as an answer to whoever sent it. */
export const keyHttp = (e: unknown): never => {
  if (e instanceof CallError) throw createError({ statusCode: 400, statusMessage: e.message });
  throw e;
};
