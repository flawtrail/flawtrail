import { parseSync } from "@slidev/parser/core";
import { slides as render, standard, type Deck } from "../src/editor.ts";
import { markdown, outline, sections, type Audience, type Brief, type Slide } from "../src/deck.ts";

// Use the exact Slidev file we offer for download. The renderer only accepts
// our fixed text dialect. It never evaluates Markdown, HTML or Vue directives.
function text(line: string) {
  const span = line.match(/^<span v-pre>([^<>]*)<\/span>$/);
  if (!span) throw new Error("Unexpected Slidev content.");
  return span[1]!.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
export function compile(brief: Brief, audience: Audience, deck?: Deck) {
  const source = markdown(deck ? render(deck, audience) : outline(brief, audience), deck?.brand ?? standard);
  const parsed = parseSync(source, "slides.md");
  const slides: Slide[] = parsed.slides.map(({ content, frontmatter }) => {
    const [title, body, ...lines] = content.split("\n").filter(l => l.startsWith("# ") || l.startsWith("<span v-pre>") || l.startsWith("- "));
    if (!title || !body || !sections.includes(frontmatter.section)) throw new Error("Incomplete Slidev deck.");
    return { section: frontmatter.section, title: text(title.slice(2)), body: text(body),
      lines: lines.map(line => text(line.slice(2))) };
  });
  return { slides, source };
}
