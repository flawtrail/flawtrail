import { composeReport, parseThemeTokens, sampleMetaOf, sampleReportWith, sampleSectionsOf, withAskedFields } from "@flawtrail/core";
import { z } from "zod";

// The draft of a theme with a made-up report, for the pictures an agent gets of what it
// made and the files somebody designing it asks for. Only the worker asks for it, with a
// token for the draft at one revision. A file is of the draft that its job holds, so that
// they can go on with the theme meanwhile.
const query = z.object({ pt: z.string().max(400), findings: z.coerce.number().pipe(z.union([z.literal(5), z.literal(50)])) });

export default defineEventHandler(async (event) => {
  const { pt, findings } = queryValid(event, query);
  const t = await db.Theme.where({ id: param(event) }).select("id", "draft").first();
  const subject = verifyToken(pt);
  if (!t || !subject) throw sayError(404, "missing.theme");
  const isIt = (draft: unknown) => subject === themePrintSubject(t.id, themeRevision(draft));
  const draft = isIt(t.draft) ? t.draft : (await heldDrafts(t.id)).find(isIt);
  if (!draft) throw sayError(404, "missing.theme");
  const tokens = parseThemeTokens(draft);
  const data = withAskedFields(sampleReportWith(findings), tokens);
  return { content: composeReport(sampleSectionsOf(data), data), meta: sampleMetaOf(data), data, tokens, ...(await renderingLibrary()), versions: [{ number: 1, name: "1.0", date: "2026-12-11T12:00:00.000Z", author: "Kari Nordmann", kind: "delivery", note: "" }] };
});
