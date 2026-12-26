import type { Computer, Directory, User } from "../directory.ts";
import type { Issues } from "../issues.ts";
import { isDc, isRodc, type Privilege } from "../privilege.ts";
import { describe } from "../rights.ts";
import { pair, yes } from "../text.ts";

// What every check gets, and what several of them need.

export interface Context {
  dir: Directory;
  who: Privilege;
  issues: Issues;
  /** When the data is from, in Unix seconds. 0 when nothing says so. */
  now: number;
}

export const DAY = 86_400;

/** Accounts people and services can sign in with. A setting on another one does no harm today. */
export const activeUsers = ({ dir }: Context): User[] => dir.of("user").filter((u) => u.enabled === true);
export const activeComputers = ({ dir }: Context): Computer[] => dir.of("computer").filter((c) => c.enabled === true);
/** Domain controllers have some settings by design. */
export const isController = (c: Computer) => isDc(c) || isRodc(c);

/** A right of someone over something. */
export interface Held {
  by: string;
  over: string;
  rights: number;
  /** Only these are worth naming. */
  mask?: number;
}
/** How rights are listed in every finding about them. */
export const listRights = ({ dir, who }: Context) => ({
  domain: (h: Held) => dir.domainOf(h.over),
  affected: (h: Held) => pair(dir.nameOf(h.by), dir.nameOf(h.over)),
  columns: ["Who", "Right", "Over", "Kind", "Privileged"],
  row: (h: Held) => [`${dir.nameOf(h.by)}${who.through(h.by)}`, describe(h.rights, h.mask), dir.nameOf(h.over), kindName(dir.kindOf(h.over)), yes(who.isPrivileged(h.over))],
});

const KIND_NAMES: Record<string, string> = { gpo: "group policy", ou: "unit", ca: "certification authority", pki: "certificate settings", template: "certificate template" };
export const kindName = (kind: string | undefined) => KIND_NAMES[kind ?? ""] ?? kind ?? "";
