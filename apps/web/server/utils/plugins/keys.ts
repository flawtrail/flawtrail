import { keySettings, type PluginManifest } from "@flawtrail/plugin-kit";
import { CallError } from "@flawtrail/plugin-kit/bytes";
import { makeKeys, publicKeys, readKeyFile, replaceKeys, type KeyRing } from "@flawtrail/plugin-kit/keys";
import type { ActivePlugin } from "./active";
import type { Installed } from "./manage";

// Keys that Flawtrail makes and uses for a plugin. They are stored apart from
// its secrets, because those can be sent to other systems: an update that calls
// a setting something else must not turn a key into a secret.

/** `copied`: the day somebody saved a copy that has all of them. */
type Kept = KeyRing & { copied?: string };
const today = () => new Date().toISOString().slice(0, 10);

export const openKeys = (stored: string): Kept => JSON.parse(decryptSecret(stored)) as Kept;
export const closeKeys = (ring: Kept): string => encryptSecret(JSON.stringify(ring));

/** The keys behind one of its settings, for a call of the plugin. */
export function ringOf(plugin: ActivePlugin, name: string): KeyRing {
  const setting = keySettings(plugin.package.manifest).find((s) => s.key === name);
  const stored = setting && plugin.keys[name];
  if (!stored) throw new CallError("invalid", `The plugin has no keys "${name}".`);
  try {
    return openKeys(stored);
  } catch {
    throw new CallError("invalid", `${setting.label} can't be read any more. An administrator has to add a saved copy in Settings → Plugins.`);
  }
}

/** The ones a version needs: those it has, and new ones for the rest. Ones it no longer asks for stay, because nobody could make them again. */
export async function keysFor(m: PluginManifest, before: Record<string, string>): Promise<Record<string, string>> {
  const made = await Promise.all(keySettings(m).filter((s) => !before[s.key]).map(async (s) => [s.key, closeKeys(await makeKeys())] as const));
  return { ...before, ...Object.fromEntries(made) };
}

/** What people see of a setting's keys. `broken`: they were encrypted with another key of Flawtrail. */
export async function keyFacts(stored: string | undefined): Promise<{ signing: string; made: string; older: number; copied: string; broken: boolean }> {
  try {
    const ring = openKeys(stored!);
    const { signing, made } = await publicKeys(ring);
    return { signing, made, older: ring.identities.length - 1, copied: ring.copied ?? "", broken: false };
  } catch {
    return { signing: "", made: "", older: 0, copied: "", broken: true };
  }
}

const KEPT = 21;
/** New keys for encryption, or the ones in a file. Both keep the old ones, so what was encrypted for those can still be read. */
export async function changeKeys(p: Installed, name: string, file: string | null): Promise<void> {
  const stored = p.keys as Record<string, string>;
  let before: Kept | null = null;
  try {
    before = openKeys(stored[name]!);
  } catch {
    // Nothing that can be kept.
  }
  if (!file && !before) throw new CallError("invalid", "These keys can't be read any more. Add a saved copy instead.");
  let after: Kept;
  if (file) {
    const read = await readKeyFile(file);
    const has = new Set(read.identities.map((i) => i.identity));
    const others = before?.identities.filter((i) => !has.has(i.identity)) ?? [];
    after = { ...read, identities: [...read.identities, ...others].slice(0, KEPT), ...(!others.length && { copied: today() }) };
  } else after = { ...(await replaceKeys(before!)), copied: undefined };
  await save(p, name, after);
}
const save = (p: Installed, name: string, keys: Kept) => prisma.plugin.update({ where: { id: p.id }, data: { keys: { ...(p.keys as Record<string, string>), [name]: closeKeys(keys) } } });

/** What goes in the file. */
export async function copyKeys(p: Installed, name: string): Promise<KeyRing> {
  const ring = openKeys((p.keys as Record<string, string>)[name]!);
  await save(p, name, { ...ring, copied: today() });
  return ring;
}
