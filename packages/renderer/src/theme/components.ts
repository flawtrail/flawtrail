import { markRaw } from "vue";
import type { ThemeCode, ThemeComponent } from "@flawtrail/core";
import type { ComponentDef, DrawProps } from "../context";
import { breaksAcrossPages } from "../custom/compile";
import { createTemplateComponent, customErrorVNode, customWrap } from "../custom/runtime";
import { compiled, componentFile, renderThemeComponent, themeErrorText, type ReportBlocks } from "./program";

/**
 * A component of a theme, for the registry. `builtin` is the built-in one that
 * it draws in another way: everything but the look stays that one's.
 */
export function themeComponentDef(c: ThemeComponent, code: ThemeCode, blocks?: ReportBlocks, builtin?: ComponentDef): ComponentDef {
  const { tag: name, inline } = c;
  // A mistake stops the Word file, as it stops the PDF.
  const draw = (props: DrawProps) => customWrap({ name, inline }, renderThemeComponent(c, code, props, blocks));
  const shown = (props: DrawProps) => {
    try {
      return draw(props);
    } catch (err) {
      const text = themeErrorText(err);
      return customWrap({ name, inline }, [customErrorVNode(text)], { "data-theme-error": text });
    }
  };
  const program = compiled(code).programs[componentFile(c.name)];
  const flow = !inline && (!!builtin?.flow || (!!program && breaksAcrossPages(program)));
  const drawn = { component: markRaw(createTemplateComponent({ name, inline }, shown)), draw, css: c.css, flow };
  if (builtin) return { ...builtin, ...drawn, builtin };
  const { label, description, icon, args } = c;
  return { name, label, description, icon, inline, args, category: "Custom", custom: true, fromTheme: true, ...drawn };
}
