import { isSecret, type PluginManifest, type SettingValues } from "@flawtrail/plugin-kit";

// Settings that a plugin takes from the server's environment while nobody filled them in: the API keys of Flawtrail's own
// plugins. The manifest names the variable, and the kit has the few names that exist (ENVIRONMENT_NAMES), so none of them
// can ask for what the server needs itself.

/** Where a version came from decides, not what it says about itself: shipped with Flawtrail, or from the signed list and made here. */
const isOurs = (v: { source: string; trust: string } | null) => v?.trust === "official" && (v.source === "bundled" || v.source === "catalog");

export interface FromEnvironment {
  /** Setting → the name of its variable. Only of those that are set. */
  names: Record<string, string>;
  /** Setting → what is in it. Never leaves the server. */
  secrets: Record<string, string>;
  settings: SettingValues;
}

export function fromEnvironment(m: Pick<PluginManifest, "settings">, version: { source: string; trust: string } | null): FromEnvironment {
  const found: FromEnvironment = { names: {}, secrets: {}, settings: {} };
  if (!isOurs(version)) return found;
  for (const s of m.settings) {
    const name = "env" in s ? s.env : undefined;
    const value = name && process.env[name]?.trim();
    if (!name || !value) continue;
    found.names[s.key] = name;
    (isSecret(s) ? found.secrets : found.settings)[s.key] = value;
  }
  return found;
}

/** What somebody typed always goes first. */
export const withEnvironment = (settings: SettingValues, env: FromEnvironment): SettingValues => ({ ...settings, ...Object.fromEntries(Object.entries(env.settings).filter(([key]) => (settings[key] ?? "") === "")) });
