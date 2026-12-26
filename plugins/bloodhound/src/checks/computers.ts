import type { Computer, User } from "../directory.ts";
import type { Severity } from "../issues.ts";
import { isEverybodyId } from "../sids.ts";
import { day, pair, yes } from "../text.ts";
import { activeComputers, activeUsers, type Context, DAY, isController, kindName } from "./context.ts";
import { supportEnded } from "./windows.ts";

// Settings of computers, and who can do what on them.

/** Extended updates can be bought for three years. After that there is nothing. */
const LAST_UPDATES = 3 * 365 * DAY;

export function checkComputers(c: Context) {
  const { dir, who, issues, now } = c;
  const computers = activeComputers(c);
  const privileged = (m: { id: string }) => who.isPrivileged(m.id);
  const name = (id: string) => dir.nameOf(id);
  const raised = (usual: Severity, worse: Severity) => (list: Computer[]) => (list.some(privileged) ? worse : usual);
  const machine = { domain: (m: Computer) => m.domain, affected: (m: Computer) => m.name, first: privileged };
  /** Old accounts of computers that are gone would only make the lists longer. */
  const inUse = (m: Computer) => now > 0 && m.lastLogon !== undefined && now - m.lastLogon < 90 * DAY;

  issues.add<Computer | User>({
    rule: "unconstrained-delegation",
    items: [...computers.filter((m) => !isController(m)), ...activeUsers(c)].filter((t) => t.unconstrained),
    domain: (t) => t.domain,
    affected: (t) => t.name,
    columns: ["Name", "Kind", "Last sign-in"],
    row: (t) => [t.name, kindName(t.kind), day(t.lastLogon)],
    severity: "high",
    caption: "Trusted for delegation to any service",
  });
  issues.add<Computer>({
    ...machine,
    rule: "laps-missing",
    // Domain controllers have no local accounts. Other systems than Windows can't have LAPS.
    items: computers.filter((m) => m.laps === false && !isController(m) && /windows/i.test(m.system ?? "") && inUse(m)),
    columns: ["Computer", "System", "Last sign-in"],
    row: (m) => [m.name, m.system ?? "", day(m.lastLogon)],
    severity: "medium",
    caption: "Computers in use without a password managed by LAPS",
  });

  const old = computers.filter(inUse).map((m) => ({ m, ended: supportEnded(m.system ?? "", now) })).filter((x) => x.ended);
  issues.add({
    rule: "unsupported-windows",
    items: old,
    domain: ({ m }) => m.domain,
    affected: ({ m }) => m.name,
    columns: ["Computer", "System", "Support ended", "Last sign-in", "Privileged"],
    row: ({ m, ended }) => [m.name, m.system!, ended, day(m.lastLogon), yes(privileged(m))],
    severity: (list) => (list.some(({ m, ended }) => privileged(m) || now - Date.parse(ended) / 1000 > LAST_UPDATES) ? "high" : "medium"),
    caption: "Computers in use with a version of Windows without support",
    first: ({ m }) => privileged(m),
  });
  issues.add<Computer>({
    ...machine,
    rule: "smb-signing",
    items: computers.filter((m) => m.signing === false),
    columns: ["Computer", "System", "Privileged"],
    row: (m) => [m.name, m.system ?? "", yes(privileged(m))],
    severity: raised("medium", "high"),
    caption: "Computers that answered without asking for SMB signing",
  });
  issues.add<Computer>({
    ...machine,
    rule: "ntlmv1",
    items: computers.filter((m) => m.lmLevel !== undefined && m.lmLevel >= 0 && m.lmLevel < 3),
    columns: ["Computer", "LmCompatibilityLevel", "Privileged"],
    row: (m) => [m.name, String(m.lmLevel), yes(privileged(m))],
    severity: raised("medium", "high"),
    caption: "Computers that use NTLMv1",
  });

  // ── Who is there, and who may be ──

  issues.add({
    rule: "privileged-sessions",
    items: computers.filter((m) => m.sessions && !privileged(m)).flatMap((m) => m.sessions!.filter((u) => who.isPrivileged(u) && dir.kindOf(u) === "user" && dir.usable(u)).map((user) => ({ user, m }))),
    domain: ({ m }) => m.domain,
    affected: ({ user, m }) => `${name(user)} on ${m.name}`,
    columns: ["Privileged account", "Computer", "System"],
    row: ({ user, m }) => [name(user), m.name, m.system ?? ""],
    severity: "high",
    caption: "Sessions of privileged accounts on ordinary computers",
  });
  issues.add({
    rule: "everybody-local-admin",
    items: computers.flatMap((m) => (m.admins ?? []).filter((id) => who.isEverybody(id)).map((by) => ({ by, m }))),
    domain: ({ m }) => m.domain,
    affected: ({ by, m }) => pair(name(by), m.name),
    columns: ["Group", "Computer", "System", "Privileged"],
    row: ({ by, m }) => [`${name(by)}${who.through(by)}`, m.name, m.system ?? "", yes(privileged(m))],
    severity: (list) => (list.some(({ m }) => privileged(m)) ? "critical" : "high"),
    caption: "Computers where everyone is local administrator",
    first: ({ m }) => privileged(m),
  });
  issues.add({
    rule: "everybody-remote-access",
    items: computers.flatMap((m) => {
      const ways = new Map<string, string[]>();
      for (const [way, ids] of Object.entries(m.remote ?? {}))
        for (const by of ids ?? []) {
          // Remote Desktop also takes the right to sign in that way, when the collector asked for it.
          const allowed = way !== "RDP" || !m.rdpRight || m.rdpRight.some((r) => r === by || r.endsWith("-555") || isEverybodyId(r));
          if (who.isEverybody(by) && allowed) ways.set(by, [...(ways.get(by) ?? []), way]);
        }
      return [...ways].map(([by, list]) => ({ by, m, ways: list.join(", ") }));
    }),
    domain: ({ m }) => m.domain,
    affected: ({ by, m }) => pair(name(by), m.name),
    columns: ["Group", "Computer", "How", "System", "Privileged"],
    row: ({ by, m, ways }) => [`${name(by)}${who.through(by)}`, m.name, ways, m.system ?? "", yes(privileged(m))],
    severity: (list) => (list.some(({ m }) => privileged(m)) ? "high" : "medium"),
    caption: "Computers where everyone can sign in from afar",
    first: ({ m }) => privileged(m),
  });

  // ── Delegation ──

  issues.add({
    rule: "rbcd",
    items: computers.flatMap((m) => (m.actors ?? []).filter((id) => who.isEverybody(id) || who.isOrdinary(id)).map((by) => ({ by, m }))),
    domain: ({ m }) => m.domain,
    affected: ({ by, m }) => pair(name(by), m.name),
    columns: ["Who", "Computer", "Privileged"],
    row: ({ by, m }) => [`${name(by)}${who.through(by)}`, m.name, yes(privileged(m))],
    severity: (list) => (list.some(({ by, m }) => privileged(m) || who.isEverybody(by)) ? "high" : "medium"),
    caption: "Who may act as other users on which computer",
    first: ({ m }) => privileged(m),
  });
  issues.add({
    rule: "delegation-privileged",
    items: delegations(c).filter(({ from, to }) => who.isPrivileged(to) && who.isOrdinary(from)),
    domain: ({ to }) => dir.domainOf(to),
    affected: ({ from, to }) => pair(name(from), name(to)),
    columns: ["Who", "Privileged system"],
    row: ({ from, to }) => [name(from), name(to)],
    severity: "high",
    caption: "Who may act as other users on a privileged system",
  });

  issues.add<Computer>({
    ...machine,
    rule: "inactive-computers",
    items: computers.filter((m) => now > 0 && m.lastLogon !== undefined && now - m.lastLogon > 180 * DAY),
    columns: ["Computer", "System", "Last sign-in"],
    row: (m) => [m.name, m.system ?? "", day(m.lastLogon)],
    severity: "info",
    caption: "Enabled computers without a sign-in in 180 days",
  });
}

/** Who may delegate to which computer. Older files name the service (cifs/dc01.nordlys.example) instead of the computer. */
export function delegations(c: Context): { from: string; to: string }[] {
  const { dir } = c;
  const accounts = [...activeUsers(c), ...activeComputers(c)].filter((a) => a.delegatesTo);
  let byName: Map<string, string> | null = null;
  const found = new Map<string, { from: string; to: string }>();
  for (const a of accounts)
    for (const target of a.delegatesTo!) {
      let to = target;
      if (target.includes("/")) {
        byName ??= new Map(dir.of("computer").map((m) => [m.name.toUpperCase(), m.id]));
        const host = target.split("/")[1]!.split(":")[0]!.toUpperCase();
        to = byName.get(host) ?? byName.get(`${host}.${a.domain}`) ?? "";
      }
      if (to && to !== a.id) found.set(`${a.id} ${to}`, { from: a.id, to });
    }
  return [...found.values()];
}
