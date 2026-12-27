// Who pays for the work, as scripts/sponsors.ts writes them to sponsors.json.

export interface Sponsor {
  /** Of the account on GitHub. Their picture is named after it. */
  id: number;
  login: string;
  /** Only when their profile has one. */
  name?: string;
  /** A company or a project, with a logo instead of a face. */
  organisation?: boolean;
  /** In public/pictures/sponsors. */
  picture?: string;
}
/** One of the amounts that can be chosen on GitHub, and what is said about it there. */
export interface Level {
  dollars: number;
  once?: boolean;
  says: string;
}
export interface Sponsors {
  /** The day GitHub was asked. */
  read: string;
  /** How many are hoped for next. As many houses stand by the water (evening.ts). */
  goal: number;
  /** The smallest first. */
  levels: Level[];
  /** Only those who chose to be seen, the first one first. */
  sponsors: Sponsor[];
}

export const calledOf = (s: Pick<Sponsor, "name" | "login">) => s.name ?? s.login;
