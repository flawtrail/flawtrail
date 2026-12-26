import type { Computer, Group, User } from "../directory.ts";
import type { Found, Severity } from "../issues.ts";
import { day, pair, yes } from "../text.ts";
import { activeComputers, activeUsers, type Context, DAY, kindName } from "./context.ts";

// Settings of single accounts.

/** Where an attribute is kept, as people have to write it to empty it. */
const ATTRIBUTES: Record<string, string> = { userpassword: "userPassword", unixpassword: "unixUserPassword", unicodepassword: "unicodePwd", sfupassword: "msSFU30Password" };
/** Members can't be delegated, among other things. */
const PROTECTED_USERS = /^S-1-5-21-[\d-]+-525$/;

export function checkAccounts(c: Context) {
  const { dir, who, issues, now } = c;
  const users = activeUsers(c);
  const privileged = (u: { id: string }) => who.isPrivileged(u.id);

  /** Accounts with the same setting: worse when one of them controls the domain. */
  const accounts = (rule: Found<User>["rule"], caption: string, items: User[], usual: Severity, raised: Severity = usual) =>
    issues.add<User>({
      rule,
      items,
      domain: (u) => u.domain,
      affected: (u) => u.name,
      columns: ["Account", "Privileged", "Password set", "Last sign-in", "Password never expires"],
      row: (u) => [u.name, yes(privileged(u)), day(u.passwordSet), day(u.lastLogon), yes(u.neverExpires === true)],
      severity: (list) => (list.some(privileged) ? raised : usual),
      caption,
      first: privileged,
    });

  // Nobody can guess a password that Windows chose.
  accounts("kerberoastable", "Enabled accounts with a service name", users.filter((u) => u.service && !u.managed), "medium", "high");
  accounts("asrep-roastable", "Enabled accounts without pre-authentication", users.filter((u) => u.noPreauth), "medium", "high");
  accounts("password-not-required", "Enabled accounts that need no password", users.filter((u) => u.passwordNotRequired), "medium", "high");
  accounts("reversible-encryption", "Enabled accounts with a password that can be read back", users.filter((u) => u.reversible), "medium", "high");

  // 0 means that the password has to be changed at the next sign-in, so its age says nothing.
  const old = (u: User) => now > 0 && !!u.passwordSet && u.passwordSet > 0 && now - u.passwordSet > 365 * DAY;
  accounts("privileged-passwords", "Privileged accounts with an old password", users.filter((u) => privileged(u) && !u.managed && (u.neverExpires || old(u))), "medium");

  issues.add<User>({
    rule: "password-attribute",
    items: users.filter((u) => u.readable),
    domain: (u) => u.domain,
    affected: (u) => u.name,
    columns: ["Account", "Attribute", "Privileged"],
    row: (u) => [u.name, u.readable!.map((a) => ATTRIBUTES[a]).join(", "), yes(privileged(u))],
    severity: (list) => (list.some(privileged) ? "critical" : "high"),
    caption: "Accounts with a value in a password attribute",
    first: privileged,
  });
  issues.add<User | Computer | Group>({
    rule: "password-description",
    items: [...users, ...activeComputers(c), ...dir.of("group")].filter((t) => t.hint),
    domain: (t) => t.domain,
    affected: (t) => t.name,
    columns: ["Object", "Kind", "Privileged"],
    row: (t) => [t.name, kindName(t.kind), yes(privileged(t))],
    severity: (list) => (list.some(privileged) ? "high" : "medium"),
    caption: "Objects with a description that looks like it has a password in it",
    first: privileged,
    confidence: "tentative",
  });
  issues.add({
    rule: "sid-history",
    items: users.filter((u) => u.sidHistory && !privileged(u)).flatMap((u) => u.sidHistory!.filter((id) => who.isPrivileged(id)).map((id) => ({ u, id }))),
    domain: ({ u }) => u.domain,
    affected: ({ u, id }) => pair(u.name, dir.nameOf(id)),
    columns: ["Account", "Has the rights of", "Last sign-in"],
    row: ({ u, id }) => [u.name, dir.nameOf(id), day(u.lastLogon)],
    severity: "high",
    caption: "Accounts with a privileged id in their SID history",
  });

  // For information.
  accounts("privileged-accounts", "Enabled accounts that control the domain", users.filter(privileged), "info");
  const guarded = new Set<string>();
  for (const g of dir.of("group")) if (PROTECTED_USERS.test(g.id)) for (const m of who.inside(g.id)) guarded.add(m);
  accounts("privileged-delegable", "Privileged accounts that can be delegated", users.filter((u) => privileged(u) && u.sensitive === false && !guarded.has(u.id) && !u.managed), "info");
  accounts("inactive-accounts", "Enabled accounts without a sign-in in 180 days", users.filter((u) => now > 0 && u.lastLogon !== undefined && now - u.lastLogon > 180 * DAY), "info");
  accounts("password-never-expires", "Enabled accounts with a password that never expires", users.filter((u) => u.neverExpires && !privileged(u) && !u.managed), "info");
}
