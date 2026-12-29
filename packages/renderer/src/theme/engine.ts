import { Fragment, defineComponent, h, provide, render, type InjectionKey, type PropType, type VNodeChild } from "vue";
import { docOutline, type DocNode } from "@flawtrail/core";
import type { RenderContext } from "../context";
import { sanitizeComponentCss, scopedCss } from "../custom/css";
import { MAX_THEME_CSS_BYTES } from "../custom/limits";
import { InTemplate, ThemeTemplateError, customErrorVNode } from "../custom/runtime";
import type { PageInfo } from "../layout/paginate";
import { renderBlocks, renderDocument } from "../nodes/render";
import { renderCssProgram } from "./css-template";
import { compiled, hasTemplate, renderTemplate, templateEnvFor, themeErrorText, type RenderInput } from "./program";
import { buildThemeScope, findingScope } from "./scope";

// The theme engine: compiles a theme's code package and renders its
// templates. `document` lays out the pages, `header`, `footer` and
// `background` draw on each one, `finding` replaces how a finding is printed,
// and styles.css restyles all of it. Any of them can be left out; the
// built-in layout fills in. Templates are interpreted, never executed.

export { hasTemplate, themeErrorText };

/** Puts something else where blocks of the document go: the paginator fills them in when it gets there. */
export type BlockPlaces = (range: [from: number, to: number]) => VNodeChild[];

/** Report content inside a theme: numbered and addressable like the built-in body. */
function reportBlocks(ctx: RenderContext, places?: BlockPlaces): RenderInput["blocks"] {
  return (doc, budget, range) => {
    if (!range) return doc ? [h(InTemplate, { budget }, () => renderBlocks(doc, ctx))] : [];
    if (places) return places(range);
    return renderDocument(doc, { ctx, outline: docOutline(doc, 6), numbered: ctx.tokens.typography.numberedHeadings, idAttr: "data-hid", range });
  };
}

/** The whole document as the theme's `document` template lays it out. Throws ThemeTemplateError. */
export function renderThemeDocument(ctx: RenderContext, doc: DocNode | null, places?: BlockPlaces): VNodeChild[] {
  return renderTemplate("document", { ctx, doc, root: buildThemeScope(ctx, doc), blocks: reportBlocks(ctx, places) });
}

/**
 * Set inside a finding the theme lays out. Findings printed in there use the
 * built-in layout, so a finding template that lists findings can't go on forever.
 */
export const IN_THEMED_FINDING: InjectionKey<boolean> = Symbol("flawtrail-themed-finding");

/** The findings that something is written in, see endlessFinding(). */
export const FINDINGS_AROUND: InjectionKey<() => readonly string[]> = Symbol("flawtrail-findings-around");

/** One finding as the theme's `finding` template prints it. A mistake shows in place of that finding. */
export const ThemedFinding = defineComponent({
  name: "ThemedFinding",
  inheritAttrs: false,
  props: { id: { type: String, required: true }, ctx: { type: Object as PropType<RenderContext>, required: true } },
  setup(props) {
    provide(IN_THEMED_FINDING, true);
    return () => {
      const f = props.ctx.report.findings.find((x) => x.id === props.id);
      if (!f) return null;
      try {
        return renderTemplate("finding", { ctx: props.ctx, doc: null, blocks: reportBlocks(props.ctx), root: { ...buildThemeScope(props.ctx, null), finding: findingScope(f, props.ctx) } });
      } catch (err) {
        return h("div", { "data-theme-error": themeErrorText(err) }, [customErrorVNode(themeErrorText(err))]);
      }
    };
  },
});

/**
 * Draws the theme's header, footer or background for one page, as DOM nodes
 * the paginator places. Undefined when the theme has no such template, so
 * the built-in one is used.
 */
export function pageTemplates(ctx: RenderContext, doc: DocNode | null) {
  let root: Record<string, unknown> | null = null;
  return (name: "header" | "footer" | "background", page: PageInfo): Node[] | undefined => {
    if (!hasTemplate(ctx, name)) return undefined;
    root ??= buildThemeScope(ctx, doc);
    let nodes: VNodeChild[];
    try {
      nodes = renderTemplate(name, { ctx, doc, page, blocks: reportBlocks(ctx), root: { ...root, page: { ...page, first: page.index === 0 } } });
    } catch (err) {
      if (ctx.mode === "print") throw err;
      nodes = [h("div", { class: `sk-chrome sk-page-${name === "footer" ? "footer" : "header"}` }, [customErrorVNode(themeErrorText(err))])];
    }
    const box = document.createElement("div");
    render(h(Fragment, nodes), box);
    const out = Array.from(box.children, (n) => n.cloneNode(true));
    render(null, box);
    return out;
  };
}

function hash(s: string): string {
  let n = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 0x01000193);
  return (n >>> 0).toString(36);
}

/**
 * The theme's stylesheet, scoped to documents using this very stylesheet, so
 * it can't restyle the app or another theme's document on the same screen.
 */
export function themeCodeCss(ctx: RenderContext): { scope: string; css: string } | null {
  const code = ctx.tokens.code;
  if (!code?.styles.trim()) return null;
  const program = compiled(code).styles;
  if (!program) return null;
  let css: string;
  try {
    const input: RenderInput = { ctx, doc: null, root: buildThemeScope(ctx, null) };
    css = sanitizeComponentCss(renderCssProgram(program, input.root, templateEnvFor(input)), MAX_THEME_CSS_BYTES * 2);
  } catch (err) {
    if (ctx.mode === "print") throw new ThemeTemplateError((err as Error).message, "styles.css");
    return null;
  }
  const scope = hash(css);
  return { scope, css: scopedCss(`.sk-doc[data-theme-code="${scope}"]`, css) };
}
