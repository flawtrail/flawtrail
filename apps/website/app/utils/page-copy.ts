import { SITE } from "#about";

/** Every page is also there as Markdown, under its own address. */
export const markdownOf = (path: string) => `${path}.md`;

/** A page the way people paste it somewhere: its text and where it is from, without what the file has for search engines. */
export function pageToCopy(file: string, path: string) {
  const start = file.search(/^# /m);
  const text = file.slice(Math.max(start, 0)).replace(/\n```json\n\{"@context"[\s\S]*$/, "").trimEnd();
  return `${text}\n\nFrom ${SITE.url}${path}\n`;
}

/** What to say to an agent that can open pages by itself. */
export const askAgent = (path: string, title: string) =>
  `Read ${SITE.url}${markdownOf(path)} ("${title}" in the guides of ${SITE.name}, the open source pentest reporting tool) and help me with it. ${SITE.url}/llms.txt lists the other pages.`;

/** Where agents can search the guides, over MCP. */
export const DOCS_MCP = `${SITE.url}/mcp`;
