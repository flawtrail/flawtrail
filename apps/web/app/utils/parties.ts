// People and groups to give something to do: the fixers of a finding, and who
// looks after a system.

export interface Party {
  kind: "person" | "group";
  id: string;
  name: string;
  title?: string;
}
export interface FoundParty extends Party {
  /** What tells them apart: a consultancy, a title, how many are in a group. */
  hint: string;
  /** Their role lets them move a fix along. Everybody in a group brings their own. */
  fixes: boolean;
}

export const partyKey = (p: Pick<Party, "kind" | "id">) => `${p.kind}:${p.id}`;
/** The same for two lists with the same owners in the same roles. */
export const ownersKey = (list: (Pick<Party, "kind" | "id"> & { role: string })[]) => list.map((o) => `${partyKey(o)}:${o.role}`).sort().join();

/** `customer`: only who can work on what belongs to that customer, or "own". */
export async function findParties(q: string, { customer, groups = true }: { customer?: string; groups?: boolean } = {}): Promise<FoundParty[]> {
  const r = await $fetch<{ items: { id: string; name: string; title: string; vendor: string | null; fixes: boolean }[]; groups: { id: string; name: string; people: number }[] }>("/api/people", { query: { q: q || undefined, customer, groups: groups ? "1" : undefined } });
  return [
    ...r.groups.map((g): FoundParty => ({ kind: "group", id: g.id, name: g.name, hint: plural(g.people, "person", "people"), fixes: true })),
    ...r.items.map((p): FoundParty => ({ kind: "person", id: p.id, name: p.name, title: p.title, hint: p.vendor ?? p.title, fixes: p.fixes })),
  ];
}
