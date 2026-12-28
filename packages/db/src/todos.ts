import { DEFAULT_TODO_WORDS, findingTodos, todoWords } from "@flawtrail/core";
import type { Prisma, PrismaClient } from "./generated/client";

// How many TODOs a finding has is kept with it, so that lists don't read the texts.
// Whoever saves a text writes the number as well. A finding without one is counted
// here: what was there before an update, in an old backup or in an engagement that
// was locked away, and whatever had another number before the organisation chose
// other words.

const AT_ONCE = 200;

/** Counts what isn't counted yet. Several can do it at the same time. `updatedAt` stays, since nobody changed anything. */
export async function countTodos(prisma: PrismaClient): Promise<number> {
  let all = 0;
  for (let n = AT_ONCE; n === AT_ONCE; all += n) {
    n = await prisma.$transaction(async (tx) => {
      const findings = await tx.$queryRaw<{ id: string; description: unknown; impact: unknown; steps: unknown; recommendation: unknown }[]>`
        SELECT "id", "description", "impact", "steps", "recommendation" FROM "Finding" WHERE "todos" IS NULL LIMIT ${AT_ONCE} FOR NO KEY UPDATE SKIP LOCKED`;
      if (!findings.length) return 0;
      const words = await todoWordsNow(tx);
      await tx.$executeRaw`
        UPDATE "Finding" f SET "todos" = c.n
        FROM unnest(${findings.map((f) => f.id)}::text[], ${findings.map((f) => findingTodos(f, words).length)}::int[]) AS c(id, n) WHERE f."id" = c.id`;
      return findings.length;
    });
  }
  return all;
}

/** The organisation chooses other words, in this transaction. What can have another number now is counted again. */
export async function forgetTodos(tx: Prisma.TransactionClient, words: string[]): Promise<void> {
  // Not all of them: with each one goes its place in the search index.
  await tx.$executeRaw`
    UPDATE "Finding" SET "todos" = NULL WHERE "todos" > 0 OR EXISTS (SELECT 1 FROM unnest(${words}::text[]) AS w WHERE strpos("plainText", w) > 0)`;
}

/** The words that count as a TODO here. */
export async function todoWordsNow(db: PrismaClient | Prisma.TransactionClient): Promise<string[]> {
  const org = await db.orgSettings.findUnique({ where: { id: "org" }, select: { todoWords: true } });
  return todoWords(org?.todoWords ?? DEFAULT_TODO_WORDS);
}
