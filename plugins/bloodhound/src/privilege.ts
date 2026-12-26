import type { Computer, Directory, Ou } from "./directory.ts";
import { coversEveryone, isDomainUsersId, isEverybodyId, isPrivilegedId } from "./sids.ts";
import { compare } from "./text.ts";

// Who controls the domain, and who is everybody. Both follow groups in
// groups, so they can only be worked out once all files were read.
//
// "Privileged" is what BloodHound calls tier zero: the built-in groups that
// control a domain, everyone in them, the domain controllers, the certificate
// authorities, and what is applied to those. Its own rights are how a domain
// works and never a weakness. The same right in other hands is.

export class Privilege {
  readonly #dir: Directory;
  readonly #privileged = new Set<string>();
  /** Groups that everybody is in through another group, with that one. */
  readonly #everybody = new Map<string, string>();
  /** Groups like Domain Users that are inside a group that controls the domain. */
  readonly escalated: { group: string; into: string }[] = [];
  readonly #inside = new Map<string, Set<string>>();

  constructor(dir: Directory) {
    this.#dir = dir;
    this.#findEverybody();
    this.#findPrivileged();
  }

  /** Whether the files say who is in which group. Without that, nobody can tell an administrator from others. */
  get knowsMembers(): boolean {
    return this.#dir.types.has("groups");
  }
  isPrivileged(id: string): boolean {
    return this.#privileged.has(id) || isPrivilegedId(id);
  }
  /** Everyone, Domain Users and so on, and the groups they are in. */
  isEverybody(id: string): boolean {
    return isEverybodyId(id) || this.#everybody.has(id);
  }
  /** " (has DOMAIN USERS in it)" for a group that is everybody only through another one. */
  through(id: string): string {
    const base = this.#everybody.get(id);
    return base ? ` (has ${this.#dir.nameOf(base)} in it)` : "";
  }
  /**
   * An account or group that shouldn't have power over others: it isn't an
   * administrator, it can sign in, and the files are good enough to know both.
   */
  isOrdinary(id: string): boolean {
    return this.knowsMembers && !this.isEverybody(id) && !this.isPrivileged(id) && this.#dir.usable(id);
  }

  /** Groups with everybody in them, from the inside out. */
  #findEverybody() {
    const groupsOf = new Map<string, string[]>();
    const base = new Set<string>();
    for (const g of this.#dir.of("group")) {
      if (isEverybodyId(g.id)) base.add(g.id);
      for (const m of g.members ?? []) {
        if (isEverybodyId(m)) base.add(m);
        else if (this.#dir.kindOf(m) !== "group") continue;
        const list = groupsOf.get(m);
        if (list) list.push(g.id);
        else groupsOf.set(m, [g.id]);
      }
    }
    // By name, so the group that is mentioned doesn't depend on the files.
    let layer = [...base].sort(compare).map((id) => ({ id, base: id }));
    while (layer.length) {
      const next: typeof layer = [];
      for (const { id, base } of layer)
        for (const group of (groupsOf.get(id) ?? []).sort(compare)) {
          if (isPrivilegedId(group)) this.escalated.push({ group: id, into: group });
          else if (!isEverybodyId(group) && !this.#everybody.has(group)) {
            this.#everybody.set(group, base);
            next.push({ id: group, base });
          }
        }
      layer = next;
    }
  }

  #findPrivileged() {
    const dir = this.#dir;
    const all = this.#privileged;
    const waiting: string[] = [];
    const add = (id: string) => {
      if (all.has(id) || dir.deleted.has(id)) return;
      all.add(id);
      waiting.push(id);
    };
    for (const t of dir.all()) if (isPrivilegedId(t.id)) add(t.id);
    for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
      const g = dir.get(id);
      if (g?.kind !== "group") continue;
      // Everybody in such a group is a finding of its own, and doesn't make all others fine.
      for (const m of g.members ?? []) if (!this.isEverybody(m)) add(m);
    }
    // The primary group isn't in the group's own list of members.
    for (const kind of ["user", "computer"] as const) for (const a of dir.of(kind)) if (a.primaryGroup && !this.isEverybody(a.primaryGroup) && this.isPrivileged(a.primaryGroup)) all.add(a.id);
    for (const c of dir.of("computer")) if (isDc(c)) all.add(c.id);

    for (const ca of dir.of("ca")) {
      all.add(ca.id);
      if (ca.host) all.add(ca.host);
    }
    for (const kind of ["domain", "pki"] as const) for (const t of dir.of(kind)) all.add(t.id);
    for (const c of dir.of("container")) if (c.adminSdHolder) all.add(c.id);

    // A policy or a unit with a privileged computer in it decides what runs there.
    const machines = dir.of("computer").filter((c) => c.enabled !== false && all.has(c.id));
    const people = dir.of("user").filter((u) => u.enabled !== false && all.has(u.id));
    for (const m of machines) for (const ou of this.unitsAbove(m.id)) all.add(ou.id);
    for (const a of [...machines, ...people]) for (const gpo of this.policiesFor(a.id)) all.add(gpo);
  }

  /** The units an object is in, the closest first. */
  unitsAbove(id: string): Ou[] {
    const out: Ou[] = [];
    for (let at = this.#dir.parents.get(id), n = 0; at && n < 50; at = this.#dir.parents.get(at), n++) {
      const t = this.#dir.get(at);
      if (t?.kind === "ou") out.push(t);
    }
    return out;
  }

  /** The policies that apply to an object: from its units and the domain, unless a unit blocks those from above. */
  policiesFor(id: string): string[] {
    const parent = this.#dir.parents.get(id);
    if (!parent) return [];
    let known = this.#policies.get(parent);
    if (!known) {
      const found = new Set<string>();
      let blocked = false;
      for (let at: string | undefined = parent, n = 0; at && n < 50; at = this.#dir.parents.get(at), n++) {
        const t = this.#dir.get(at);
        if (t?.kind !== "ou" && t?.kind !== "domain") continue;
        for (const l of t.links ?? []) if (!blocked || l.enforced) found.add(l.gpo);
        blocked ||= t.kind === "ou" && t.blocks === true;
      }
      this.#policies.set(parent, (known = [...found]));
    }
    return known;
  }
  readonly #policies = new Map<string, string[]>();

  /** Everyone in a group, through other groups too, and the group itself. */
  inside(id: string): Set<string> {
    let all = this.#inside.get(id);
    if (all) return all;
    all = new Set([id]);
    // A Set also gives what is added to it on the way.
    for (const at of all) {
      const g = this.#dir.get(at);
      if (g?.kind === "group") for (const m of g.members ?? []) if (!this.#dir.deleted.has(m)) all.add(m);
    }
    this.#inside.set(id, all);
    return all;
  }

  /** Whether everyone in `other` is also in `group`. */
  #covers(group: string, other: string): boolean {
    if (group === other || coversEveryone(group)) return true;
    const kind = this.#dir.kindOf(other);
    return (isDomainUsersId(group) && (kind === "user" || kind === "group") && !isEverybodyId(other)) || this.inside(group).has(other);
  }

  /**
   * Who is in both lists, as the widest group that is. Some attacks take two
   * rights, and people have one through this group and the other through that.
   */
  inBoth(a: string[], b: string[]): string[] {
    const found = new Set<string>();
    const meet = (x: string, y: string) => {
      if (this.#covers(y, x)) return void found.add(x);
      if (this.#covers(x, y)) return void found.add(y);
      const [small, large] = [this.inside(x), this.inside(y)].sort((s, t) => s.size - t.size) as [Set<string>, Set<string>];
      for (const id of small) if (large.has(id)) found.add(id);
    };
    for (const x of a) for (const y of b) meet(x, y);
    // Whoever is in a group that was found has it through that group.
    return [...found].filter((id) => ![...found].some((g) => g !== id && this.#covers(g, id) && !this.#covers(id, g))).sort(compare);
  }
}

export const isDc = (c: Computer) => c.isDc === true || /^S-1-5-21-[\d-]+-516$/.test(c.primaryGroup ?? "");
/** Read-only domain controllers have some of the same settings, and those are meant to be there. */
export const isRodc = (c: Computer) => /^S-1-5-21-[\d-]+-521$/.test(c.primaryGroup ?? "");
