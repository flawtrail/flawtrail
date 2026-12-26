import { z } from "zod";
import { search } from "../../../app/utils/search";

export default defineMcpTool({
  name: "search_docs",
  description: `Finds sections of the guides and the plugins' pages: installing, updating, backups, Kubernetes, customers, connecting agents, imports, webhooks, report themes, writing plugins. Every word has to be there, so use few.`,
  annotations: { readOnlyHint: true, openWorldHint: false },
  inputSchema: { query: z.string().trim().min(2).max(200).describe("A few words, such as: restore backup") },
  inputExamples: [{ query: "restore backup" }, { query: "gateway api" }],
  handler: async ({ query }) => {
    const found = search((await searchIndex()).sections, query, 12);
    if (!found.length) return "Nothing has all of these words. Try fewer, or list_pages for what there is.";
    return found.map((f) => `${f.title} (in ${f.guide})\n${addressOf(f.to)}\n${f.around}`).join("\n\n");
  },
});
