import { domainKey, parseIp, parseNetwork, whoKey, type Finder, type SourceMapping, type Who } from "@flawtrail/core/inventory";
import { and } from "@prisma/orm-postgres/orm-client";
import { groupsFor, peopleFor } from "../access";
import type { Db } from "../client";
import { grouped } from "./settle";

// Which person, group or system a source means. Only by exactly the same name, email address or key, and only when
// there is one: a wrong owner is worse than none.

const plain = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
class Names {
  private readonly ids = new Map<string, string | null>();
  add(id: string, ...names: string[]) {
    this.ids.set(id, id);
    for (const name of names.map(plain).filter(Boolean)) this.ids.set(name, this.ids.has(name) && this.ids.get(name) !== id ? null : id);
  }
  find = (name: string): string | null => this.ids.get(name) ?? this.ids.get(plain(name)) ?? null;
}

export async function finderFor(db: Db, customerId: string | null, mapping?: Pick<SourceMapping, "people">): Promise<Finder & { assets: Map<string, string> }> {
  const [people, groups, systems] = await Promise.all([
    db.User.where((u) => and(u.kind.eq("human"), u.isActive.eq(true), peopleFor(customerId)(u))).select("id", "name", "email").all(),
    db.Group.where(groupsFor(customerId)).select("id", "name").all(),
    db.System.where({ customerId, archived: false }).select("id", "key", "name").all(),
  ]);
  const by = { person: new Names(), group: new Names(), system: new Names() };
  for (const p of people) by.person.add(p.id, p.name, p.email);
  for (const g of groups) by.group.add(g.id, g.name);
  for (const s of systems) by.system.add(s.id, s.key, s.name);
  // What an administrator matched counts, as long as the person or group is still one of these.
  // The same name can be somebody else at another customer, so there can be several.
  const matched = grouped(mapping?.people ?? [], (m) => plain(m.name));
  const assets = new Map<string, string>();
  return {
    assets,
    who(name, type) {
      for (const m of matched.get(plain(name)) ?? []) {
        const id = type === "person" ? m.userId : m.groupId;
        if (id && by[type].find(id)) return id;
      }
      return by[type].find(name);
    },
    system: by.system.find,
    asset: (name) => assets.get(name) ?? assets.get(assetKeyOf(name)) ?? null,
  };
}
/** How an address, a network or a name is kept, for what somebody wrote. */
export const assetKeyOf = (value: string): string => parseIp(value)?.text ?? parseNetwork(value)?.text ?? domainKey(value) ?? plain(value);

/** People and groups in a field, as rows (InventoryContact). */
export const contactRows = (assetId: string, field: string, value: unknown, sourceId: string | null) =>
  (Array.isArray(value) ? (value as Who[]) : []).map((w, order) => ({
    assetId, field, sourceId, order,
    userId: "user" in w ? w.user : null,
    groupId: "group" in w ? w.group : null,
    name: "name" in w ? w.name : "",
  }));
export { whoKey };
