import { readFileSync, writeFileSync } from "node:fs";
import type { Stars } from "../app/utils/stars.ts";
import { SITE } from "../site.ts";
import { NoAnswer, ask, say } from "./github.ts";

// How many gave the repository a star, for the button at the top of every page: asks GitHub,
// and writes it to stars.json. So the page has the number already, and whoever reads it asks
// GitHub for nothing.
//
//   node scripts/stars.ts
//
// Without an answer everything stays as it is, as with scripts/contributors.ts.

const FILE = new URL("../stars.json", import.meta.url);

/** `address`: of a repository on github.com. */
export async function readStars(address: string): Promise<number> {
  const count = (await ask<{ stargazers_count?: unknown }>(`/repos/${new URL(address).pathname.slice(1)}`))?.stargazers_count;
  if (!Number.isSafeInteger(count) || (count as number) < 0) throw new NoAnswer("it can't be read from here");
  return count as number;
}

if (import.meta.main) {
  try {
    const now: Stars = { read: new Date().toISOString().slice(0, 10), stars: await readStars(SITE.repository) };
    writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`);
    console.log(`${now.stars} stars.`);
  } catch (e) {
    if (!(e instanceof NoAnswer)) throw e;
    const before = JSON.parse(readFileSync(FILE, "utf8")) as Stars;
    say(`GitHub didn't say how many stars there are (${e.message}). stars.json stays as it is, with ${before.stars} from ${before.read}.`);
  }
}
