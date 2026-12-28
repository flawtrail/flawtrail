import { DEFAULT_TODO_WORDS, findingTodos, todoWords } from "@flawtrail/core";
import type { Db } from "./client";
import { sql } from "./sql";

// How many TODOs a finding has is kept with it, so that lists don't read the texts.
// Whoever saves a text writes the number as well. A finding without one is counted
// here: what was there before an update, in an old backup or in an engagement that
// was locked away, and whatever had another number before the organisation chose
// other words.

const AT_ONCE = 200;

/** Counts what isn't counted yet. Several can do it at the same time. `updatedAt` stays, since nobody changed anything. */
export async function countTodos(db: Db): Promise<number> {
  let all = 0;
  for (let n = AT_ONCE; n === AT_ONCE; all += n) {
    n = await db.transaction(async (tx) => {
      const findings = await tx.Finding.where((f) => f.todos.isNull()).select("id", "description", "impact", "steps", "recommendation").limit(AT_ONCE).forNoKeyUpdate({ skipLocked: true }).all();
      if (!findings.length) return 0;
      const words = await todoWordsNow(tx);
      await tx.run(sql`
        UPDATE "Finding" f SET "todos" = c.n
        FROM unnest(${findings.map((f) => f.id)}::text[], ${findings.map((f) => findingTodos(f, words).length)}::int[]) AS c(id, n) WHERE f."id" = c.id`);
      return findings.length;
    });
  }
  return all;
}

/** The organisation chooses other words, in this transaction. What can have another number now is counted again. */
export async function forgetTodos(tx: Db, words: string[]): Promise<void> {
  // Not all of them: with each one goes its place in the search index.
  await tx.run(sql`
    UPDATE "Finding" SET "todos" = NULL WHERE "todos" > 0 OR EXISTS (SELECT 1 FROM unnest(${words}::text[]) AS w WHERE strpos("plainText", w) > 0)`);
}

/** The words that count as a TODO here. */
export async function todoWordsNow(db: Db): Promise<string[]> {
  const org = await db.OrgSettings.where({ id: "org" }).select("todoWords").first();
  return todoWords(org?.todoWords ?? DEFAULT_TODO_WORDS);
}
