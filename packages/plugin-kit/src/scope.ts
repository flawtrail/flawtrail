// The scope of an engagement, as a plugin keeps it up to date from somewhere
// else. What becomes of its targets is worked out here, so that Flawtrail and
// the test harness do the same.

/** As many as one plugin can have in an engagement. What people wrote isn't among them. */
export const MAX_SCOPE = 1_000;

export interface Target {
  kind: string;
  value: string;
  notes: string;
  inScope: boolean;
}

/** The same for one target, however somebody wrote it: without https://, with the host in small letters, and without a slash at the end. */
export function targetKey(value: string): string {
  const bare = value.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const path = bare.search(/[/?#]/);
  return path < 0 ? bare.toLowerCase() : bare.slice(0, path).toLowerCase() + bare.slice(path);
}

/** The same for one target on one side of the scope. */
export const targetSide = (t: Target) => `${t.inScope} ${targetKey(t.value)}`;

export interface ScopeDiff<Row extends Target> {
  /** New ones, and where they are among what was given. */
  add: { target: Target; at: number }[];
  /** Ones that say something else now. */
  change: { row: Row; target: Target }[];
  /** Ones that aren't among what was given, or that somebody wrote by now. */
  remove: Row[];
  /** What it means for whoever tests there: a target that is on this side now, or that isn't mentioned any more. */
  added: Target[];
  removed: Target[];
}

/** What the plugin hears of it. */
export const countScope = ({ change, added, removed }: ScopeDiff<Target>) => ({ added: added.length, removed: removed.length, changed: change.filter(({ row, target }) => row.inScope === target.inScope).length });

/**
 * What to do with the targets a plugin brought before, so that they are what it
 * gives now. What people wrote stays: a target that they have on the same side
 * isn't added again, and on the other side both are there.
 */
export function scopeDiff<Row extends Target>(people: readonly Target[], brought: readonly Row[], given: readonly Target[]): ScopeDiff<Row> {
  const theirs = new Set(people.map(targetSide));
  const wanted = new Map<string, { target: Target; at: number }>();
  given.forEach((target, at) => {
    const side = targetSide(target);
    if (!theirs.has(side) && !wanted.has(side)) wanted.set(side, { target, at });
  });

  const kept: { row: Row; target: Target }[] = [];
  const take = (row: Row, key: string) => {
    const found = wanted.get(key);
    if (!found) return false;
    wanted.delete(key);
    kept.push({ row, target: found.target });
    return true;
  };
  const left = brought.filter((row) => !take(row, targetSide(row)));
  // One that moved to the other side is the same one still, with the system that somebody chose for it.
  const remove = left.filter((row) => !take(row, targetSide({ ...row, inScope: !row.inScope })));
  const add = [...wanted.values()];
  const moved = kept.filter(({ row, target }) => row.inScope !== target.inScope);
  return {
    add,
    change: kept.filter(({ row, target }) => row.kind !== target.kind || row.value !== target.value || row.notes !== target.notes || row.inScope !== target.inScope),
    remove,
    added: [...moved, ...add].map(({ target }) => target),
    removed: remove.filter((row) => !theirs.has(targetSide(row))),
  };
}
