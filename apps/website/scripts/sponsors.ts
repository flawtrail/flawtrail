import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Level, Sponsor, Sponsors } from "../app/utils/sponsors.ts";
import { LEFT_OUT, SPONSORING } from "../site.ts";
import { LOGIN, NoAnswer, ask, fetchPictures, plainName, say } from "./github.ts";

// Who sponsors the work, for /sponsors and the picture in the README: asks GitHub, and writes
// them to sponsors.json, with their pictures beside it in public/pictures/sponsors. Only those
// who chose to be seen. GitHub answers this only with a GITHUB_TOKEN; any will do.
//
//   GITHUB_TOKEN=… node scripts/sponsors.ts
//
// Without an answer everything stays as it is, as with scripts/contributors.ts.

const FILE = new URL("../sponsors.json", import.meta.url);
const PICTURES = new URL("../public/pictures/sponsors/", import.meta.url);

/** `includePrivate`: who doesn't want to be seen isn't even in the answer. */
const QUERY = `query($login: String!) {
  user(login: $login) {
    sponsorsListing {
      activeGoal { kind targetValue }
      tiers(first: 20, orderBy: { field: MONTHLY_PRICE_IN_CENTS, direction: ASC }) { nodes { description monthlyPriceInDollars isOneTime } }
    }
    sponsorshipsAsMaintainer(first: 100, includePrivate: false, orderBy: { field: CREATED_AT, direction: ASC }) {
      nodes { sponsorEntity { __typename ... on User { databaseId login name } ... on Organization { databaseId login name } } }
    }
  }
}`;

interface Entity { __typename?: string; databaseId?: number; login?: string; name?: string | null }
interface Answer {
  data?: {
    user?: {
      sponsorsListing?: { activeGoal?: { kind: string; targetValue: number } | null; tiers?: { nodes?: ({ description?: string; monthlyPriceInDollars?: number; isOneTime?: boolean } | null)[] } } | null;
      sponsorshipsAsMaintainer?: { nodes?: ({ sponsorEntity?: Entity | null } | null)[] } | null;
    } | null;
  } | null;
}

/** What is written about an amount on GitHub, in Markdown, as one plain line. */
const plainLine = (text: unknown) => (typeof text === "string" ? text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*+]|#+)\s+/, "").replaceAll(/[*_`]/g, "").trim()).filter(Boolean).join(". ").replaceAll(/([.!?])\. /g, "$1 ").slice(0, 200) : "");

const sponsorOf = (e: Entity | null | undefined): Sponsor[] => {
  if (!e || !Number.isSafeInteger(e.databaseId) || e.databaseId! <= 0 || !LOGIN.test(e.login ?? "") || LEFT_OUT.includes(e.login!.toLowerCase())) return [];
  const name = plainName(e.name);
  return [{ id: e.databaseId!, login: e.login!, ...(name && name !== e.login && { name }), ...(e.__typename === "Organization" && { organisation: true }) }];
};

/** Everybody who can be seen, as GitHub knows them now. */
export async function readSponsors(login: string, before: Sponsors): Promise<Omit<Sponsors, "read">> {
  const user = (await ask<Answer>("/graphql", { query: QUERY, variables: { login } }))?.data?.user;
  if (!user?.sponsorshipsAsMaintainer?.nodes) throw new NoAnswer("it can't be read from here");
  const sponsors = user.sponsorshipsAsMaintainer.nodes.flatMap((n) => sponsorOf(n?.sponsorEntity));
  const levels = (user.sponsorsListing?.tiers?.nodes ?? []).flatMap((t): Level[] => (t && Number.isSafeInteger(t.monthlyPriceInDollars) ? [{ dollars: t.monthlyPriceInDollars!, ...(t.isOneTime && { once: true }), says: plainLine(t.description) }] : []));
  const goal = user.sponsorsListing?.activeGoal;
  return {
    goal: goal?.kind === "TOTAL_SPONSORS_COUNT" && goal.targetValue > 0 ? goal.targetValue : before.goal,
    levels: levels.length ? levels : before.levels,
    sponsors: sponsors.map((s) => ({ ...s, picture: before.sponsors.find((b) => b.id === s.id)?.picture })),
  };
}

if (import.meta.main) {
  const before = JSON.parse(readFileSync(FILE, "utf8")) as Sponsors;
  try {
    const now = await readSponsors(SPONSORING.login, before);
    await fetchPictures(now.sponsors, PICTURES);
    writeFileSync(FILE, `${JSON.stringify({ read: new Date().toISOString().slice(0, 10), ...now } satisfies Sponsors, null, 2)}\n`);
    console.log(`${now.sponsors.length} sponsors and ${now.levels.length} amounts in ${fileURLToPath(FILE)}.`);
  } catch (e) {
    if (!(e instanceof NoAnswer)) throw e;
    say(`GitHub didn't say who sponsors the work (${e.message}). sponsors.json stays as it is, with ${before.sponsors.length} in it from ${before.read}.`);
  }
}
