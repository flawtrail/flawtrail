import { composeLetter, emptyReportData, letterTokens, parseThemeTokens, type DocNode, type ReportData } from "@flawtrail/core";
import { loadLetter, todoWordsNow } from "@flawtrail/db";
import { z } from "zod";

// Everything the /print page needs to render a report: a delivered version
// (?v=) exactly as it was delivered, the live report (?drafts=1 with the
// findings still in QA), or the customer letter (?letter=1). The PDF worker calls this with a print token (?pt=)
// that is good for exactly this report: a theme can print its own address, and
// whoever reads that in the PDF must not get to see what is still in QA.
const query = z.object({ v: z.coerce.number().int().min(1).optional(), drafts: z.enum(["1", "0"]).optional(), letter: z.literal("1").optional(), pt: z.string().max(400).optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const q = queryValid(event, query);
  const viaToken = verifyToken(q.pt ?? null) === printSubject(id, { version: q.v, drafts: q.drafts === "1", letter: !!q.letter });
  if (q.letter) {
    const letter = viaToken ? await loadLetter(prisma, id) : (await requireLetter(event, id)).letter;
    if (!letter) notFound("That engagement");
    const { tokens } = await themeTokensFor(letter.theme);
    // Nothing of the report comes along, so that it can't end up in the letter.
    return { ...composeLetter(letter.source, letter.choices), data: emptyReportData(), tokens: letterTokens(tokens), components: [], fields: [], versions: [] };
  }
  if (!viaToken) {
    const a = await requireEngagement(event, id);
    if (!q.v && a.view !== "full") notFound("That engagement");
  }
  const [lib, versions] = await Promise.all([renderingLibrary(), reportVersions(id)]);
  if (q.v) {
    const v = await prisma.reportVersion.findUnique({ where: { engagementId_number: { engagementId: id, number: q.v } }, include: { themeVersion: true } });
    if (!v) notFound("That version");
    const tokens = v.themeVersion ? parseThemeTokens(v.themeVersion.tokens) : (await themeTokensFor({ themeId: null, themeVersionId: null })).tokens;
    return { content: v.content as unknown as DocNode, meta: v.meta, data: v.data, tokens, ...lib, components: pinComponents(lib.components, v.components as unknown as LibraryComponent[]), versions: versions.filter((x) => x.number <= v.number), pictures: await pictureSizes(v.data as unknown as ReportData) };
  }
  const r = await liveReport(id, { drafts: q.drafts === "1" });
  // Whoever proofreads a draft sees what is still to be written.
  return { content: r.content, meta: r.meta, data: r.data, tokens: r.tokens, ...lib, versions, todoWords: await todoWordsNow(prisma) };
});
