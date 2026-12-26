import type { PluginPermission } from "@flawtrail/plugin-kit/permissions";

// The sentence on /plugins/custom that says what a plugin should do, and what such a
// plugin would have to ask for. `needs` is what the official ones ask for to do the same.

export interface Wish {
  when: string;
  does: string;
  where: string;
}

// Short, so that each fits on a line of a phone.
export const WHEN: { id: string; says: string; needs: PluginPermission[] }[] = [
  { id: "released", says: "a finding is released", needs: ["read:findings"] },
  { id: "due", says: "a deadline is close", needs: ["read:findings"] },
  { id: "fixed", says: "a retest passes", needs: ["read:findings"] },
  { id: "delivered", says: "a report is delivered", needs: ["read:engagements", "read:findings"] },
  { id: "pressed", says: "somebody asks for it", needs: ["read:findings"] },
];
export const DOES: { id: string; says: string; where: string; needs: PluginPermission[] }[] = [
  { id: "ticket", says: "make a ticket in", where: "our ticket system", needs: ["write:remediation"] },
  { id: "message", says: "send a message to", where: "our chat", needs: [] },
  { id: "row", says: "write it down in", where: "our risk register", needs: [] },
];

export function wishOf({ when, does, where }: Wish) {
  const w = WHEN.find((x) => x.id === when) ?? WHEN[0]!, d = DOES.find((x) => x.id === does) ?? DOES[0]!;
  const place = where.trim() || d.where;
  return { sentence: `When ${w.says}, ${d.says} ${place}.`, place, needs: [...new Set([...w.needs, ...d.needs])] };
}
