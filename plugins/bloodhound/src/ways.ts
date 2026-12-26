import { copiers } from "./checks/rights.ts";
import { anyName } from "./checks/certificates.ts";
import type { Context } from "./checks/context.ts";
import { delegations } from "./checks/computers.ts";
import type { Acl, Kind } from "./directory.ts";
import { type Edge, type Node, preference, weaknessOf } from "./edges.ts";
import { propose } from "./paths.ts";
import { isDc } from "./privilege.ts";
import { bits, RIGHTS, TAKEOVER } from "./rights.ts";
import { follow, type Hop, walkBack } from "./routes.ts";
import { isEverybodyId, isSummitId } from "./sids.ts";
import { pair, yes } from "./text.ts";

// Attack paths from the files of a collector: how any account in the domain
// gets to control of it. BloodHound does the same with more kinds of steps.
// Only steps that work by themselves are used here, without a password that
// has to be guessed or a weakness that isn't in the data.

const MAX_PATHS = 3;
/** Longer ones exist in every domain, and nobody walks them. */
const MAX_STEPS = 8;

export function findWays(c: Context) {
  const { dir, who, issues } = c;
  // Without groups nobody can say where a membership leads.
  if (!who.knowsMembers) return;

  const add = (map: Map<string, string[]>, key: string, value: string) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  const controllers = new Map<string, string[]>();
  const signedIn = new Map<string, string[]>();
  const delegating = new Map<string, string[]>();
  for (const m of dir.of("computer")) {
    if (m.enabled !== true) continue;
    if (isDc(m)) add(controllers, m.domain, m.id);
    for (const user of m.sessions ?? []) add(signedIn, user, m.id);
  }
  for (const { from, to } of delegations(c)) add(delegating, to, from);
  const certificates = new Map<string, string[]>();
  for (const { by, template } of anyName(c)) add(certificates, template.domain, by);

  /** Who can take over an object of this kind through its access list, and with which right. Lists are shared, so this is worked out once for each. */
  const known = new Map<Acl, Map<Kind, { by: string; kind: string }[]>>();
  const throughRights = (id: string) => {
    const t = dir.get(id);
    const rights = t && TAKEOVER[t.kind];
    if (!rights || !t.acl?.length) return [];
    let byKind = known.get(t.acl);
    if (!byKind) known.set(t.acl, (byKind = new Map()));
    let list = byKind.get(t.kind);
    if (!list) {
      const mask = bits(...rights);
      list = t.acl.filter((g) => g.rights & mask && (who.isEverybody(g.by) || dir.usable(g.by))).map((g) => ({ by: g.by, kind: rights.find((r) => g.rights & RIGHTS.get(r)!)! }));
      byKind.set(t.kind, list);
    }
    // The password can only be read when there is one.
    return t.kind === "computer" && t.laps !== true ? list.filter((x) => x.kind !== "ReadLAPSPassword") : list;
  };

  const into = (id: string): Hop[] => {
    const t = dir.get(id);
    const hops: Hop[] = throughRights(id).map(({ by, kind }) => ({ from: by, to: id, kind }));
    const more = (kind: string, from: Iterable<string> | undefined) => {
      for (const f of from ?? []) if (f !== id && (who.isEverybody(f) || dir.usable(f))) hops.push({ from: f, to: id, kind });
    };
    switch (t?.kind) {
      case "group":
        more("MemberOf", t.members);
        break;
      case "user":
        more("HasSession", signedIn.get(id));
        break;
      case "computer":
        more("AdminTo", t.admins);
        more("AllowedToAct", t.actors);
        more("AllowedToDelegate", delegating.get(id));
        more("GPOAppliesTo", who.policiesFor(id));
        more("Contains", who.unitsAbove(id).map((ou) => ou.id));
        break;
      case "domain":
        more("DCSync", copiers(c, t).map((x) => x.by));
        more("DCFor", controllers.get(t.domain));
        more("ADCSESC1", certificates.get(t.domain));
        break;
    }
    return hops.sort((a, b) => preference(a.kind) - preference(b.kind));
  };

  const goals: string[] = dir.of("domain").map((d) => d.id);
  for (const g of dir.of("group")) if (isSummitId(g.id)) goals.push(g.id);
  const walk = walkBack(goals, { into, isStart: isEverybodyId, name: (id) => dir.nameOf(id), maxSteps: MAX_STEPS });

  const node = (id: string): Node => ({ name: dir.nameOf(id), kind: dir.kindOf(id) ?? "", domain: dir.domainOf(id), everybody: who.isEverybody(id), privileged: who.isPrivileged(id) });
  const seen = new Set<string>();
  const chosen: Edge[][] = [];
  for (const exit of walk.exits) {
    if (chosen.length >= MAX_PATHS) break;
    const hops = follow(walk, exit);
    // A right over a hundred administrators is one path, not a hundred.
    const shape = JSON.stringify([exit.from, exit.kind, dir.kindOf(exit.to), ...hops.slice(1).map((h) => [h.kind, h.to])]);
    if (seen.has(shape)) continue;
    seen.add(shape);
    chosen.push(hops.map((h) => ({ kind: h.kind, from: node(h.from), to: node(h.to) })));
  }

  // Rights that are only a problem because of where they lead.
  const links = new Map<string, Edge>();
  for (const e of chosen.flat()) {
    const w = weaknessOf(e);
    if (w && (w.rule === "rights-on-path" || w.rule === "user-local-admin")) links.set(`${w.rule} ${w.affected}`, e);
  }
  for (const rule of ["rights-on-path", "user-local-admin"] as const)
    issues.add({
      rule,
      items: [...links.values()].filter((e) => weaknessOf(e)!.rule === rule),
      domain: (e) => weaknessOf(e)!.domain,
      affected: (e) => pair(e.from.name, e.to.name),
      columns: ["Who", "Right", "Over", "Privileged"],
      row: (e) => [e.from.name, e.kind, e.to.name, yes(e.to.privileged)],
      severity: (list) => (list.some((e) => weaknessOf(e)!.severity === "high") ? "high" : "medium"),
      caption: "Rights that are part of an attack path",
    });
  for (const edges of chosen) propose(issues, edges);
}
