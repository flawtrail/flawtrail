import { z } from "zod";

export default defineMcpTool({
  name: "read_page",
  description: "A whole page of the website as Markdown, by its path as search_docs or list_pages gives it.",
  annotations: { readOnlyHint: true, openWorldHint: false },
  inputSchema: { path: z.string().max(200).describe("Such as /docs/operations or /plugins/jira") },
  inputExamples: [{ path: "/docs/operations" }],
  handler: async ({ path }) => {
    const page = (await pageList()).find((p) => p.path === pathIn(path));
    if (!page) throw createError({ statusCode: 404, message: "There is no such page. list_pages has them all." });
    return readPage(page.path);
  },
});
