import { UPLOADS, listBackups, madeAt, pathOf, type BackupPlace, type BackupSettings, type Found, type Shelf } from "./place";
import { readContents } from "./read";

// Removes old backups from a folder, and then the uploads that no backup needs
// any more: what is deleted in Flawtrail has to go from its backups in the end.
// Counts backups and not days on the calendar, so when no new ones are made, the
// old ones stay.

/** The ones to remove, of a list with the newest first. */
export function tooOld(found: Found[], keep: { days: number; weeks: number }, now = Date.now()): Found[] {
  const count: Record<Shelf, number> = { daily: keep.days, weekly: keep.weeks, "before-restore": keep.weeks };
  const kept: Record<Shelf, Set<string>> = { daily: new Set(), weekly: new Set(), "before-restore": new Set() };
  return found.filter((b) => {
    // One that was cut off. It could also be one that is being made.
    if (!b.finished) return now - madeAt(b.name).getTime() > 86_400_000;
    // All of a day stay together: the last one of a bad day may hold less than the first.
    const day = b.name.slice(0, 10);
    const days = kept[b.shelf];
    if (days.has(day)) return false;
    if (days.size >= count[b.shelf]) return true;
    days.add(day);
    return false;
  });
}

/** `keepUploads`: some of them couldn't be read just now, so an old copy may be the only good one. */
export async function cleanUp({ place, days, weeks }: Pick<BackupSettings, "place" | "days" | "weeks">, keepUploads = false): Promise<void> {
  if (!place.tidy) return;
  const found = await listBackups(place);
  const old = new Set(tooOld(found, { days, weeks }));
  for (const b of old) {
    // Its contents first: from then on it counts as unfinished, should this be stopped halfway.
    for (const file of [...b.files].sort()) await place.remove(file);
  }
  if (!keepUploads) await removeUploads(place, found.filter((b) => !old.has(b)));
  await place.tidy();
}

async function removeUploads(place: BackupPlace, kept: Found[]): Promise<void> {
  const needed = new Set<string>();
  try {
    for (const b of kept.filter((b) => b.finished)) for (const path of (await readContents(place, pathOf(b))).uploads) needed.add(path);
  } catch {
    // One that can't be read, perhaps from another SECRETS_KEY. Nobody knows what it needs, so everything stays.
    return;
  }
  for (const path of await place.list(UPLOADS)) if (!needed.has(path.split("/").slice(2).join("/"))) await place.remove(path);
}
