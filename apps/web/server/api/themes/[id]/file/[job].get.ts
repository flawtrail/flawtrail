import { z } from "zod";

const MIME = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
const query = z.object({ download: z.literal("1").optional() });

/** How far the file of a draft is, or with ?download=1 the file. */
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const { name } = await getTheme(param(event));
  const { format, status, error, file } = await themeFileOf(user, param(event), param(event, "job"));
  if (!queryValid(event, query).download) return { status, error };
  if (status !== "done") throw sayError(404, "missing.file");
  setResponseHeaders(event, { "Content-Type": MIME[format], "Cache-Control": "private, no-store", "Content-Disposition": contentDisposition(`${name}.${format}`) });
  return file();
});
