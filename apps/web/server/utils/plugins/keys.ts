import { keySettings, type PluginManifest } from "@flawtrail/plugin-kit";
import { CallError } from "@flawtrail/plugin-kit/bytes";
import type { Prisma } from "@flawtrail/db";
import { makeKeys, MAX_IDENTITIES, publicKeys, readKeyFile, replaceKeys, type KeyRing } from "@flawtrail/plugin-kit/keys";
import type { ActivePlugin } from "./active";

// Keys that Flawtrail makes and uses for a plugin. They are stored apart from
// its secrets, because those can be sent to other systems: an update that calls
// a setting something else must not turn a key into a secret.

/**
 * `copied`: the day somebody saved a copy that has all of them. `unread`: what
 * was here when a saved copy took its place, and couldn't be read, still encrypted.
 */
type Kept = KeyRing & { copied?: string; unread?: string[] };
const today = () => new Date().toISOString().slice(0, 10);
const notIn = (has: KeyRing["identities"], more: KeyRing["identities"]) => more.filter((i) => !has.some((h) => h.identity === i.identity));

export function openKeys(stored: string): Kept {
  const ring = JSON.parse(decryptSecret(stored)) as Kept;
  // Flawtrail's own key was only wrong for a while: what was put away then can be read again.
  for (const before of ring.unread ?? []) {
    try {
      const found = notIn(ring.identities, openKeys(before).identities);
      if (found.length) Object.assign(ring, { identities: [...ring.identities, ...found], copied: undefined });
      ring.unread = ring.unread!.filter((u) => u !== before);
    } catch {
      // Not yet.
    }
  }
  return ring;
}
export const closeKeys = (ring: Kept): string => encryptSecret(JSON.stringify(ring));

/**
 * All keys of a plugin, for whoever is about to write them. One at a time: two
 * that read them together would each write back what they read, and the keys of
 * one would be gone for good.
 */
export async function lockKeys(tx: Prisma.TransactionClient, id: string): Promise<Record<string, string>> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`keys of ${id}`}))`;
  const plugin = await tx.plugin.findUnique({ where: { id }, select: { keys: true } });
  return (plugin?.keys ?? {}) as Record<string, string>;
}
/** Writes what `change` makes of the keys in one setting. */
const rewrite = (id: string, name: string, change: (stored: string) => Promise<Kept> | Kept): Promise<Kept> =>
  prisma.$transaction(async (tx) => {
    const keys = await lockKeys(tx, id);
    if (!keys[name]) throw sayError(404, "plugin.noKeys");
    const after = await change(keys[name]);
    await tx.plugin.update({ where: { id }, data: { keys: { ...keys, [name]: closeKeys(after) } } });
    return after;
  });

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
export async function keyFacts(stored: string): Promise<{ signing: string; made: string; older: number; copied: string; broken: boolean }> {
  try {
    const ring = openKeys(stored);
    const { signing, made } = await publicKeys(ring);
    return { signing, made, older: ring.identities.length - 1, copied: ring.copied ?? "", broken: false };
  } catch {
    return { signing: "", made: "", older: 0, copied: "", broken: true };
  }
}

/** New keys for encryption, or the ones in a file. Both keep the old ones, so what was encrypted for those can still be read. */
export async function changeKeys(id: string, name: string, file: string | null): Promise<void> {
  const read = file === null ? null : await readKeyFile(file);
  await rewrite(id, name, async (stored) => {
    let before: Kept | null = null;
    try {
      before = openKeys(stored);
    } catch {
      if (!read) throw new CallError("invalid", "These keys can't be read any more. Add a saved copy instead.");
    }
    if (!read) return { ...(await replaceKeys(before!)), ...(before!.unread && { unread: before!.unread }), copied: undefined };
    const others = before ? notIn(read.identities, before.identities) : [];
    if (read.identities.length + others.length > MAX_IDENTITIES) throw new CallError("limit", `Together with the keys that are here, that is more than ${MAX_IDENTITIES}. Nothing was changed.`);
    const unread = before ? before.unread : [stored];
    return { ...read, identities: [...read.identities, ...others], ...(unread && { unread }), ...(!others.length && { copied: today() }) };
  });
}

/** What goes in the file. */
export const copyKeys = (id: string, name: string): Promise<KeyRing> => rewrite(id, name, (stored) => ({ ...openKeys(stored), copied: today() }));
