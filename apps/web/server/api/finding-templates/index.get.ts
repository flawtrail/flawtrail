import { contains, everything, hasSome, or } from "@flawtrail/db";
import { z } from "zod";

const query = z.object({
  q: z.string().trim().max(200).optional(),
  category: z.string().trim().max(60).optional(),
  archived: z.enum(["0", "1"]).default("0"),
});

// The finding template library. Testers read it when they write findings;
// library.manage keeps it.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryRead(event);
  const q = queryValid(event, query);
  const terms = q.q ? await searchTerms(q.q) : [];
  const typed = q.q;
  const rows = await db.FindingTemplate.where({ archived: q.archived === "1" })
    .where((t) => (q.category ? t.category.eq(q.category) : everything()))
    .where((t) => (typed ? or(...terms.map((w) => contains(t.title, w)), t.cwe.eq(typed.replace(/^CWE-/i, "")), hasSome(t.tags, terms), contains(t.category, typed)) : everything()))
    .orderBy([(t) => t.category.asc(), (t) => t.title.asc()])
    .select("id", "title", "category", "severity", "cvssVector", "cwe", "owasp", "tags", "language", "archived", "updatedAt")
    .include("findings", (f) => f.where((f) => f.engagement.some(wall(user))).count())
    .all();
  const categories = await db.FindingTemplate.where({ archived: false }).groupBy("category").orderBy((t) => t.category.asc()).aggregate((all) => ({ n: all.count() }));
  return {
    templates: rows.map((r) => templateSummary(r, r.findings)),
    categories: categories.map((c) => ({ name: c.category, count: c.n })),
  };
});
