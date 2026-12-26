import type { Acl, Domain, Kind } from "../directory.ts";
import type { Severity } from "../issues.ts";
import { bits, DANGEROUS, describe } from "../rights.ts";
import { isKrbtgtId } from "../sids.ts";
import { compare, pair } from "../text.ts";
import { type Context, type Held, listRights } from "./context.ts";

// Who has rights that only administrators should have.

const COPY = bits("GetChanges");
const COPY_ALL = bits("GetChangesAll");
/** Rights over the domain that have the other two in them. */
const EVERYTHING = bits("GenericAll", "AllExtendedRights");

/**
 * Who can copy the password hashes of a domain. It takes two rights, and
 * people can have one through this group and the other through that one.
 */
export function copiers({ who }: Context, d: Domain): { by: string; how: string }[] {
  const having = (mask: number) => (d.acl ?? []).filter((g) => g.rights & mask && (who.isEverybody(g.by) || who.isOrdinary(g.by)));
  const found = new Map<string, string>();
  for (const g of having(EVERYTHING)) found.set(g.by, describe(g.rights, EVERYTHING));
  const names = (mask: number) => having(mask).map((g) => g.by);
  for (const by of who.inBoth(names(COPY), names(COPY_ALL))) if (!found.has(by) && (who.isEverybody(by) || who.isOrdinary(by))) found.set(by, "GetChanges, GetChangesAll");
  return [...found].map(([by, how]) => ({ by, how })).sort((a, b) => compare(a.by, b.by));
}

/** The account that Microsoft Entra Connect makes for itself. It needs this right for password hash synchronisation. */
const SYNCHRONISES = /^(?:MSOL_|AAD_|SYNC_)/i;

export function checkRights(c: Context) {
  const { dir, who, issues } = c;
  const name = (id: string) => dir.nameOf(id);

  issues.add({
    rule: "everybody-privileged",
    items: who.escalated,
    domain: ({ into }) => dir.domainOf(into),
    affected: ({ group, into }) => pair(name(group), name(into)),
    columns: ["Group", "Is in"],
    row: ({ group, into }) => [`${name(group)}${who.through(group)}`, name(into)],
    severity: "critical",
    caption: "Groups with everyone in them, inside a privileged group",
  });

  issues.add({
    rule: "dcsync",
    items: dir.of("domain").flatMap((d) => copiers(c, d).map((x) => ({ ...x, d }))),
    domain: ({ d }) => d.domain,
    affected: ({ by, d }) => pair(name(by), d.name),
    columns: ["Who", "Right", "Kind"],
    row: ({ by, how }) => [`${name(by)}${who.through(by)}`, how, dir.kindOf(by) ?? ""],
    severity: (list) => (list.some((x) => who.isEverybody(x.by)) ? "critical" : list.every((x) => SYNCHRONISES.test(name(x.by))) ? "medium" : "high"),
    caption: "Who can copy the password hashes of the domain",
    first: ({ by }) => who.isEverybody(by),
    note: (list) => (list.some((x) => SYNCHRONISES.test(name(x.by))) ? "At least one of them looks like the account of Microsoft Entra Connect, going by its name. That one needs the right if password hash synchronisation is in use. Its server then has to be protected as well as a domain controller." : ""),
  });

  // Objects in the same place share one list, so each list is only judged once.
  const everybody: Held[] = [];
  const others: Held[] = [];
  const judged = new Map<Acl, Partial<Record<Kind, { all: Acl; some: Acl }>>>();
  for (const t of dir.all()) {
    const mask = DANGEROUS[t.kind];
    if (!mask || !t.acl?.length) continue;
    // A right over an account that is switched off gives nothing. krbtgt always is, and matters anyway.
    if ((t.kind === "user" || t.kind === "computer") && t.enabled !== true && !isKrbtgtId(t.id)) continue;
    let byKind = judged.get(t.acl);
    if (!byKind) judged.set(t.acl, (byKind = {}));
    const list = (byKind[t.kind] ??= {
      all: t.acl.filter((g) => g.rights & mask && who.isEverybody(g.by)),
      some: t.acl.filter((g) => g.rights & mask && who.isOrdinary(g.by)),
    });
    if (!list.all.length && !list.some.length) continue;
    // Full control of the domain is the finding about DCSync.
    const counts = (rights: number) => t.kind !== "domain" || !(rights & EVERYTHING);
    for (const g of list.all) if (counts(g.rights)) everybody.push({ by: g.by, over: t.id, rights: g.rights, mask });
    if (list.some.length && who.isPrivileged(t.id)) for (const g of list.some) if (counts(g.rights) && g.by !== t.id) others.push({ by: g.by, over: t.id, rights: g.rights, mask });
  }
  const privileged = (h: Held) => who.isPrivileged(h.over);
  issues.add({
    ...listRights(c),
    rule: "rights-everybody",
    items: everybody,
    severity: (list): Severity => (list.some(privileged) ? "critical" : "high"),
    caption: "Rights of groups that everyone is in",
    first: privileged,
  });
  issues.add({
    ...listRights(c),
    rule: "rights-privileged",
    items: others,
    severity: "high",
    caption: "Rights over privileged objects",
  });
}
