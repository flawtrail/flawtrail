export default defineMcpTool({
  name: "list_pages",
  description: "Every page of the website with a line about it: features, guides, official plugins.",
  annotations: { readOnlyHint: true, openWorldHint: false },
  handler: async () => (await pageList()).map((p) => `${p.path}: ${p.title}${p.says ? `. ${p.says}` : ""}`).join("\n"),
});
