import { INHERITED, RIGHTS } from "./rights.ts";
import { domainSidOf, isNobodyId, isPrivilegedId, wellKnownName } from "./sids.ts";
import { compare, oneLine } from "./text.ts";

// What is kept of a collection: a small record for each object, by its id.
// The files refer to each other by id and come in any order, so nothing is
// judged before all of them were read. `undefined` always means that the
// files don't say, and that is never a weakness.

/** One entry of an access list. Everything the same account may do is together in `rights`. */
export interface Grant {
  by: string;
  rights: number;
}
export type Acl = readonly Grant[];

interface Base {
  id: string;
  name: string;
  /** NORDLYS.EXAMPLE, or "" when the files don't say. */
  domain: string;
  acl?: Acl;
}
interface Principal extends Base {
  /** The description looks like it has a password in it. */
  hint?: boolean;
}
interface Account extends Principal {
  enabled?: boolean;
  unconstrained?: boolean;
  /** Unix seconds. 0 or less: never. */
  passwordSet?: number;
  lastLogon?: number;
  primaryGroup?: string;
  /** Ids, or names of services in older files. */
  delegatesTo?: string[];
}
export interface User extends Account {
  kind: "user";
  service?: boolean;
  noPreauth?: boolean;
  passwordNotRequired?: boolean;
  neverExpires?: boolean;
  reversible?: boolean;
  sensitive?: boolean;
  /** Windows chooses and changes the password. */
  managed?: boolean;
  /** Attributes with a password that can be read. Never the passwords. */
  readable?: string[];
  sidHistory?: string[];
}
export interface Computer extends Account {
  kind: "computer";
  laps?: boolean;
  system?: string;
  isDc?: boolean;
  signing?: boolean;
  lmLevel?: number;
  /** Resource-based delegation: who may act as anyone here. */
  actors?: string[];
  sessions?: string[];
  admins?: string[];
  /** Who can sign in from afar, by the way they do it. */
  remote?: Partial<Record<"RDP" | "WinRM" | "DCOM", string[]>>;
  /** Who has the right to sign in over RDP, on top of being in the group. */
  rdpRight?: string[];
}
export interface Group extends Principal {
  kind: "group";
  members?: string[];
}
export interface Link {
  gpo: string;
  enforced: boolean;
}
export interface Domain extends Base {
  kind: "domain";
  links?: Link[];
  machineQuota?: number;
  minLength?: number;
  lockout?: number;
  history?: number;
  passwordFlags?: number;
  trusts?: { name: string; type: string; direction: string; filtering: boolean | undefined }[];
}
export interface Ou extends Base {
  kind: "ou";
  links?: Link[];
  blocks?: boolean;
}
export interface Template extends Base {
  kind: "template";
  enabled?: boolean;
  chooseSubject?: boolean;
  authentication?: boolean;
  approval?: boolean;
  signatures?: number;
  schema?: number;
  usages?: string[];
}
export interface Ca extends Base {
  kind: "ca";
  templates?: string[];
  host?: string;
  chooseSan?: boolean;
  encrypted?: boolean;
  /** Who may manage it, from its own settings. */
  managers?: Acl;
  /** The files say who may ask it for a certificate. */
  enrollKnown?: boolean;
  /** Enrolment agents are limited to certain people or templates. */
  agentsRestricted?: boolean;
  endpoints?: { url: string; http: boolean | undefined; https: boolean | undefined; epa: boolean | undefined }[];
}
/** Containers, group policies, and what certificates hang on: only who may change them matters. */
interface Plain<K> extends Base {
  kind: K;
  /** Its access list is copied to every privileged account. */
  adminSdHolder?: boolean;
}
export type Thing = User | Computer | Group | Domain | Ou | Template | Ca | Plain<"container"> | Plain<"gpo"> | Plain<"pki">;
export type Kind = Thing["kind"];
type Of<K extends Kind> = Extract<Thing, { kind: K }>;

const NONE: Acl = [];

export class Directory {
  /** What was in the files: users, groups … */
  readonly types = new Set<string>();
  readonly #things = new Map<string, Thing>();
  /** Where each object is, for the policies that apply to it. */
  readonly parents = new Map<string, string>();
  /** Objects that are in the recycle bin still have rights and memberships. */
  readonly deleted = new Set<string>();
  /** What others say an account is, for those that have no record. */
  readonly #hints = new Map<string, Kind>();
  readonly #principals = new Map<string, string | null>();
  readonly #acls = new Map<string, Acl>();
  readonly #words = new Map<string, string>();
  readonly #domains = new Map<string, string>();
  readonly #byKind = new Map<Kind, Thing[]>();

  /** One copy of a text that many objects have. */
  word(text: string): string {
    const known = this.#words.get(text);
    if (known === undefined) this.#words.set(text, text);
    return known ?? text;
  }

  /**
   * The same object can be there twice: collected again, or once for its
   * sessions only. What is read later counts, and what it doesn't say stays.
   */
  add(thing: Thing) {
    this.#byKind.clear();
    const old = this.#things.get(thing.id);
    this.#things.set(thing.id, thing);
    this.deleted.delete(thing.id);
    if (old?.kind === thing.kind) {
      if (old.kind === "computer" && thing.kind === "computer" && old.sessions && thing.sessions) thing.sessions = [...new Set([...old.sessions, ...thing.sessions])];
      for (const [k, v] of Object.entries(old)) (thing as unknown as Record<string, unknown>)[k] ??= v;
      if (thing.name === thing.id) thing.name = old.name;
      thing.domain ||= old.domain;
    }
    const sid = thing.domain && (thing.kind === "domain" ? thing.id : domainSidOf(thing.id));
    if (sid && !this.#domains.has(sid)) this.#domains.set(sid, thing.domain);
  }
  remove(id: string) {
    this.#byKind.clear();
    this.#things.delete(id);
    this.deleted.add(id);
  }

  get size() {
    return this.#things.size;
  }
  get(id: string): Thing | undefined {
    return this.#things.get(id);
  }
  all(): Iterable<Thing> {
    return this.#things.values();
  }
  of<K extends Kind>(kind: K): Of<K>[] {
    let list = this.#byKind.get(kind);
    if (!list) {
      list = [];
      for (const t of this.#things.values()) if (t.kind === kind) list.push(t);
      this.#byKind.set(kind, list);
    }
    return list as Of<K>[];
  }
  aclOf(id: string): Acl {
    return this.#things.get(id)?.acl ?? NONE;
  }

  /** Someone in an access list or a group. `type` is what the file says it is. */
  hint(id: string, type: unknown) {
    const kind = type === "User" ? "user" : type === "Group" ? "group" : type === "Computer" ? "computer" : null;
    if (kind && !this.#hints.has(id)) this.#hints.set(id, kind);
  }
  /** Undefined for an id that nobody can say anything about, such as one of a deleted account. */
  kindOf(id: string): Kind | undefined {
    return this.#things.get(id)?.kind ?? this.#hints.get(id);
  }
  /** Someone who can use what they have: not deleted, not switched off, and not an id without anybody behind it. */
  usable(id: string): boolean {
    const t = this.#things.get(id);
    if (!t) return !this.deleted.has(id) && (this.#hints.has(id) || !!wellKnownName(id));
    return (t.kind !== "user" && t.kind !== "computer") || t.enabled !== false;
  }

  /**
   * An access list. Entries of the built-in administrators are left out while
   * reading: they are on every object, and never a finding.
   */
  acl(entries: unknown): Acl | undefined {
    if (!Array.isArray(entries) || !entries.length) return undefined;
    const grants = new Map<string, number>();
    for (const e of entries as Record<string, unknown>[]) {
      const right = RIGHTS.get(e?.RightName);
      if (right === undefined || typeof e.PrincipalSID !== "string") continue;
      let by = this.#principals.get(e.PrincipalSID);
      if (by === undefined) {
        const id = e.PrincipalSID.toUpperCase();
        by = isPrivilegedId(id) || isNobodyId(id) ? null : this.word(id);
        this.#principals.set(e.PrincipalSID, by);
        this.hint(id, e.PrincipalType);
      }
      if (by === null) continue;
      const all = (grants.get(by) ?? INHERITED) | right;
      grants.set(by, e.IsInherited === true ? all : all & ~INHERITED);
    }
    if (!grants.size) return NONE;
    // Objects in the same place mostly have the same list, so it is kept once.
    const sorted = [...grants].sort(([a], [b]) => compare(a, b));
    const key = sorted.join();
    let acl = this.#acls.get(key);
    if (!acl) this.#acls.set(key, (acl = sorted.map(([by, rights]) => ({ by, rights }))));
    return acl;
  }

  domainOf(id: string): string {
    const t = this.#things.get(id);
    if (t?.domain) return t.domain;
    return this.#domains.get(id) ?? this.#domains.get(domainSidOf(id)) ?? oneLine(/^(.+)-S-1-/.exec(id)?.[1] ?? "", 200);
  }
  nameOf(id: string): string {
    const name = this.#things.get(id)?.name;
    if (name && name !== id) return name;
    const known = wellKnownName(id);
    const domain = this.domainOf(id);
    return oneLine(known ? `${known}${domain && `@${domain}`}` : id, 200);
  }

  /**
   * When the data is from: the newest sign-in or password in it. Ages are
   * counted from then, so the same file always gives the same findings.
   */
  collectedAt(): number {
    const now = Date.now() / 1000 + 86_400;
    let latest = 0;
    for (const t of this.#things.values()) {
      if (t.kind !== "user" && t.kind !== "computer") continue;
      for (const at of [t.lastLogon, t.passwordSet]) if (at && at > latest && at < now) latest = at;
    }
    return latest;
  }
}
