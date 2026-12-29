import type { Editor, Range } from "@tiptap/core";
import type { ComponentDef } from "@flawtrail/renderer";
import { fuzzyScore, resolveProps, compactProps, type DocNode } from "@flawtrail/core";
import type { SnippetItem } from "./context";

// Everything that can be inserted from the "/" menu, the "{{" picker and the
// command palette, as one list of items with a run() action.

export interface InsertItem {
  id: string;
  title: string;
  description?: string;
  icon: string;
  group: string;
  keywords?: string[];
  shortcut?: string;
  run: (editor: Editor, range?: Range) => void;
}

function chain(editor: Editor, range?: Range) {
  const c = editor.chain().focus();
  return range ? c.deleteRange(range) : c;
}

export function textBlockItems(): InsertItem[] {
  return [
    { id: "paragraph", title: "Text", description: "Plain paragraph", icon: "pilcrow", group: "Text", keywords: ["paragraph", "p"], run: (e, r) => chain(e, r).setParagraph().run() },
    { id: "h1", title: "Heading 1", description: "Chapter", icon: "heading-1", group: "Text", keywords: ["h1", "title", "chapter"], shortcut: "Mod+Alt+1", run: (e, r) => chain(e, r).setHeading({ level: 1 }).run() },
    { id: "h2", title: "Heading 2", description: "Section", icon: "heading-2", group: "Text", keywords: ["h2", "section"], shortcut: "Mod+Alt+2", run: (e, r) => chain(e, r).setHeading({ level: 2 }).run() },
    { id: "h3", title: "Heading 3", description: "Subsection", icon: "heading-3", group: "Text", keywords: ["h3"], shortcut: "Mod+Alt+3", run: (e, r) => chain(e, r).setHeading({ level: 3 }).run() },
    { id: "h4", title: "Heading 4", description: "Unnumbered heading", icon: "heading-4", group: "Text", keywords: ["h4"], run: (e, r) => chain(e, r).setHeading({ level: 4 }).run() },
    { id: "bullets", title: "Bulleted list", icon: "list", group: "Lists", keywords: ["ul", "bullet", "unordered"], shortcut: "Mod+Shift+8", run: (e, r) => chain(e, r).toggleBulletList().run() },
    { id: "numbers", title: "Numbered list", icon: "list-ordered", group: "Lists", keywords: ["ol", "ordered", "numbered"], shortcut: "Mod+Shift+7", run: (e, r) => chain(e, r).toggleOrderedList().run() },
    { id: "tasks", title: "Checklist", icon: "list-checks", group: "Lists", keywords: ["todo", "task", "check"], shortcut: "Mod+Shift+9", run: (e, r) => chain(e, r).toggleTaskList().run() },
    { id: "quote", title: "Quote", icon: "quote", group: "Blocks", keywords: ["blockquote", "citation"], run: (e, r) => chain(e, r).toggleBlockquote().run() },
    { id: "callout", title: "Callout", description: "Highlighted note or warning", icon: "info", group: "Blocks", keywords: ["note", "warning", "info", "admonition", "box"], run: (e, r) => chain(e, r).toggleCallout("info").run() },
    { id: "table", title: "Table", description: "3 × 3 with a header row", icon: "table", group: "Blocks", keywords: ["grid", "rows"], run: (e, r) => chain(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { id: "image", title: "Image", description: "Upload or drop a picture", icon: "image", group: "Blocks", keywords: ["picture", "figure", "photo", "img"], run: (e, r) => chain(e, r).insertFigure({}).run() },
    { id: "code", title: "Code", icon: "square-code", group: "Blocks", keywords: ["code block", "snippet", "pre"], run: (e, r) => chain(e, r).toggleCodeBlock().run() },
    { id: "divider", title: "Divider", icon: "minus", group: "Blocks", keywords: ["hr", "rule", "line"], run: (e, r) => chain(e, r).setHorizontalRule().run() },
    { id: "pagebreak", title: "Page break", description: "Start a new page in print", icon: "separator-horizontal", group: "Blocks", keywords: ["new page", "break"], shortcut: "Mod+Enter", run: (e, r) => chain(e, r).insertPageBreak().run() },
  ];
}

/** A place for what is still to be written, with the caret where the note goes. It can stand in the middle of a sentence. */
export function todoItem(words: string[]): InsertItem[] {
  if (!words[0]) return [];
  const [before, after] = [`[${words[0]}: `, "]"];
  return [
    {
      id: "todo",
      title: "To-do",
      description: "Something still to be written",
      icon: "list-todo",
      group: "Text",
      keywords: ["todo", "tbd", "fixme", "note to self"],
      run: (e, r) => {
        const at = r?.from ?? e.state.selection.from;
        chain(e, r).insertContentAt(at, { type: "text", text: before + after }).setTextSelection(at + before.length).run();
      },
    },
  ];
}

/** Insert a component and select it so the properties panel opens on it. */
export function insertComponent(editor: Editor, def: ComponentDef, range?: Range, props?: Record<string, unknown>): void {
  const initial = props ?? compactProps(def.args, resolveProps(def.args, {}));
  const c = chain(editor, range);
  if (def.inline) {
    c.insertContent({ type: "componentInline", attrs: { name: def.name, props: initial } }).run();
    return;
  }
  const anchor = range?.from ?? editor.state.selection.from;
  c.insertContent({ type: "componentBlock", attrs: { name: def.name, props: initial } }).run();
  // Select the new block so its properties open in the inspector.
  const { doc } = editor.state;
  let found = -1;
  doc.nodesBetween(Math.max(0, anchor - 4), Math.min(doc.content.size, anchor + 4), (node, pos) => {
    if (found < 0 && node.type.name === "componentBlock" && node.attrs.name === def.name) found = pos;
    return found < 0;
  });
  if (found >= 0) editor.commands.setNodeSelection(found);
}

/** The ones of the document's theme come first: they are few, and made for this document. */
export function componentItems(components: ComponentDef[], themeName = ""): InsertItem[] {
  const shown = components.filter((def) => !def.hidden);
  return [...shown.filter((def) => def.fromTheme), ...shown.filter((def) => !def.fromTheme)].map((def) => ({
    id: `cmp:${def.name}`,
    title: def.label,
    description: def.description,
    icon: def.icon,
    group: def.fromTheme ? themeName || "Report theme" : def.custom ? "Custom components" : `Components`,
    keywords: [def.name, def.category, ...(def.keywords ?? [])],
    run: (e, r) => insertComponent(e, def, r),
  }));
}

export function snippetItems(snippets: SnippetItem[]): InsertItem[] {
  return snippets.map((s) => ({
    id: `snippet:${s.id}`,
    title: s.name,
    description: s.description,
    icon: "text-quote",
    group: "Snippets",
    keywords: ["snippet"],
    run: (e, r) => chain(e, r).insertContent((s.content as DocNode).content ?? []).run(),
  }));
}

/** Rank items for a query; keeps group order for an empty query. The limit is above what a theme can bring along and all of our own. */
export function filterItems(items: InsertItem[], query: string, limit = 120): InsertItem[] {
  const q = query.trim();
  if (!q) return items.slice(0, limit);
  return items
    .map((it) => ({ it, s: Math.max(fuzzyScore(q, it.title), ...(it.keywords ?? []).map((k) => fuzzyScore(q, k) * 0.9), fuzzyScore(q, it.description ?? "") * 0.5) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.it);
}
