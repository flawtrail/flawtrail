import { Extension, type Editor, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion, type SuggestionOptions, type SuggestionProps } from "@tiptap/suggestion";
import { VueRenderer } from "@tiptap/vue-3";
import SuggestionMenu from "../ui/SuggestionMenu.vue";
import { filterItems, type InsertItem } from "../blocks";

// Two suggestion menus share one implementation:
//   "/"   at the start of a block or after a space: every block, component and snippet
//   "{{"  anywhere: components only (the quick component picker)

export interface SuggestMenuOptions {
  char: string;
  pluginKey: string;
  items: () => InsertItem[];
  /** Header shown above the list. */
  title?: string;
  allowSpaces?: boolean;
  startOfLine?: boolean;
  allowedPrefixes?: string[] | null;
}

type MenuExposed = { onKeyDown: (e: KeyboardEvent) => boolean };

/** Moves a menu that would stick out at the right of the screen, as on a phone. */
const onScreen: NonNullable<NonNullable<SuggestionOptions["floatingUi"]>["middleware"]>[number] = {
  name: "onScreen",
  fn: ({ x, rects }) => ({ x: Math.max(8, Math.min(x, document.documentElement.clientWidth - rects.floating.width - 8)) }),
};

function suggestionFor(editor: Editor, o: SuggestMenuOptions): Omit<SuggestionOptions<InsertItem, InsertItem>, "editor"> {
  return {
    char: o.char,
    pluginKey: new PluginKey(o.pluginKey),
    allowSpaces: o.allowSpaces ?? false,
    startOfLine: o.startOfLine ?? false,
    allowedPrefixes: o.allowedPrefixes === undefined ? [" "] : o.allowedPrefixes,
    // Not inside code, not while someone else's caret is here.
    shouldShow: ({ editor: e }) => !e.isActive("codeBlock") && e.isEditable,
    items: ({ query }) => filterItems(o.items(), query),
    floatingUi: { middleware: [onScreen] },
    command: ({ editor: e, range, props }) => props.run(e, range),
    render: () => {
      let renderer: VueRenderer | null = null;
      let unmount: (() => void) | null = null;
      return {
        onStart: (props: SuggestionProps<InsertItem, InsertItem>) => {
          renderer = new VueRenderer(SuggestionMenu, {
            editor,
            props: { field: editor.view.dom, items: props.items, query: props.query, title: o.title, command: (item: InsertItem) => props.command(item) },
          });
          if (renderer.element) unmount = props.mount(renderer.element as HTMLElement, {});
        },
        onUpdate: (props: SuggestionProps<InsertItem, InsertItem>) => {
          renderer?.updateProps({ items: props.items, query: props.query, title: o.title, command: (item: InsertItem) => props.command(item) });
        },
        onKeyDown: ({ event }) => {
          if (event.key === "Escape") return false;
          return (renderer?.ref as MenuExposed | undefined)?.onKeyDown(event) ?? false;
        },
        onExit: () => {
          unmount?.();
          unmount = null;
          renderer?.destroy();
          renderer = null;
        },
      };
    },
  };
}

export const SuggestMenu = Extension.create<SuggestMenuOptions>({
  name: "suggestMenu",

  addOptions() {
    return { char: "/", pluginKey: "slash", items: () => [] };
  },

  addProseMirrorPlugins() {
    return [Suggestion({ editor: this.editor, ...suggestionFor(this.editor, this.options) })];
  },
});

export type { Range };
