// Everybody who helped, as scripts/contributors.ts writes them to contributors.json.

/** What a part of the work is called in "12 commits to …". */
export const PARTS = { app: "the app", plugins: "plugins", themes: "report themes", guides: "the guides", website: "this website" };
export type Part = keyof typeof PARTS;

export interface Work {
  commits: number;
  /** Bug reports that were closed as done. */
  bugs: number;
  parts: Part[];
}
export interface Contributor {
  /** Of the account on GitHub. It stays when somebody takes another login, and their picture is named after it. */
  id: number;
  login: string;
  /** Only when their profile has one. */
  name?: string;
  /** In public/pictures/contributors. */
  picture?: string;
  /** By repository. One that can't be read keeps what was known of it. */
  work: Record<string, Work>;
}
export interface Contributors {
  /** The day GitHub was asked. */
  read: string;
  /** Most commits first. */
  people: Contributor[];
}

/** Everything somebody did, in all repositories together. */
export function workOf({ work }: Pick<Contributor, "work">): Work {
  const all = Object.values(work);
  return {
    commits: all.reduce((sum, w) => sum + w.commits, 0),
    bugs: all.reduce((sum, w) => sum + w.bugs, 0),
    parts: (Object.keys(PARTS) as Part[]).filter((p) => all.some((w) => w.parts.includes(p))),
  };
}

const list = new Intl.ListFormat("en-GB");
const count = (n: number, one: string) => `${n.toLocaleString("en-GB")} ${one}${n === 1 ? "" : "s"}`;

/** Such as "12 commits to the app and plugins, and 1 solved bug report". */
export function saysOf(person: Pick<Contributor, "work">) {
  const { commits, bugs, parts } = workOf(person);
  const code = commits ? count(commits, "commit") + (parts.length ? ` to ${list.format(parts.map((p) => PARTS[p]))}` : "") : "";
  return [code, bugs ? count(bugs, "solved bug report") : ""].filter(Boolean).join(", and ");
}

/** What people call them. */
export const nameOf = (person: Contributor) => person.name ?? person.login;
