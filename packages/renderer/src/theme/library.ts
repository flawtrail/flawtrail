import { BUILTIN_CATALOGUE, componentNames, ownFields, themeComponents, type ComponentArg, type ThemeCode } from "@flawtrail/core";
import { breaksAcrossPages, type PNode, type Program } from "../custom/compile";
import type { Expr } from "../custom/expr";
import { THEME_HELPERS, compiled, componentFile } from "./program";

// A theme's component as one of the organisation's, which every report can
// have. Those know the report and its colors, but not the theme it is in.

export interface LibraryCopy {
  /** What the library can take in. A component in there can't have a built-in one's name. */
  component: { name: string; label: string; description: string; icon: string; inline: boolean; args: ComponentArg[]; template: string; css: string };
  /** What it uses that only its theme has, in words for the person who copies it. With any of these it doesn't work outside the theme. */
  needs: string[];
  /** What stays behind, though it works without. */
  loses: string[];
}

/** Names that only the templates of a theme can read. */
const THEME_ONLY = new Set(["tokens", "cover", "toc", "sections", "findings", "finding", "watermark", "page", "mode"]);
const PRINTS = new Set(["report-rich", "report-code"]);

interface Uses {
  names: Set<string>;
  settings: Set<string>;
  helpers: Set<string>;
  tags: Set<string>;
}

/** What a template reads and calls that it doesn't make itself. */
function usesOf(program: Program): Uses {
  const uses: Uses = { names: new Set(), settings: new Set(), helpers: new Set(), tags: new Set() };
  const expr = (e: Expr | null, own: ReadonlySet<string>): void => {
    if (!e) return;
    switch (e.k) {
      case "id":
        if (!own.has(e.n)) uses.names.add(e.n);
        return;
      case "mem":
        if (e.o.k === "id" && e.o.n === "s" && !own.has("s") && typeof e.p === "string") uses.settings.add(e.p);
        expr(e.o, own);
        if (typeof e.p !== "string") expr(e.p, own);
        return;
      case "call":
        if (e.f.k === "id") uses.helpers.add(e.f.n);
        else expr(e.f, own);
        return e.a.forEach((a) => expr(a, own));
      case "arrow":
        return expr(e.b, new Set([...own, ...e.ps]));
      case "chain":
        return expr(e.e, own);
      case "arr":
        return e.items.forEach((x) => expr(x, own));
      case "obj":
        return e.props.forEach((p) => {
          if (typeof p.key !== "string") expr(p.key, own);
          expr(p.v, own);
        });
      case "un":
        return expr(e.a, own);
      case "bin":
      case "log":
        expr(e.l, own);
        return expr(e.r, own);
      case "cond":
        return [e.t, e.y, e.n].forEach((x) => expr(x, own));
      case "tpl":
        return e.e.forEach((x) => expr(x, own));
    }
  };
  const node = (n: PNode, own: ReadonlySet<string>): void => {
    if ("binds" in n) for (const b of n.binds) expr(b.e, own);
    if ("show" in n) expr(n.show, own);
    switch (n.t) {
      case "interp":
        return expr(n.e, own);
      case "if":
        return n.branches.forEach((b) => {
          expr(b.test, own);
          node(b.node, own);
        });
      case "for":
        expr(n.source, own);
        return node(n.body, new Set([...own, n.value, ...[n.key, n.index].filter((x) => x !== null)]));
      case "el":
        expr(n.text, own);
        return n.children.forEach((c) => node(c, own));
      case "frag":
        return n.children.forEach((c) => node(c, own));
      case "engine":
        uses.tags.add(n.name);
        return n.children.forEach((c) => node(c, own));
      case "partial":
        uses.tags.add(`theme-${n.name}`);
        return;
      case "cmp":
        uses.tags.add(n.name);
    }
  };
  for (const n of program.nodes) node(n, new Set());
  return uses;
}

/** A component of this theme for the organisation's library, or null when the theme has none with this name. */
export function themeComponentForLibrary(code: ThemeCode, name: string): LibraryCopy | null {
  const c = themeComponents(code).find((x) => x.name === name);
  if (!c) return null;
  const { programs, issues } = compiled(code);
  const program = programs[componentFile(name)];
  const component = { name: c.overrides ? `${name}-copy` : name, label: c.label, description: c.description, icon: c.icon, inline: c.inline, args: c.args, template: c.template, css: c.css };
  const loses = c.docxTemplate === undefined ? [] : ["Its own template for Word. In Word it is drawn like on the page"];
  if (!program) return { component, loses, needs: [issues.find((i) => i.file === componentFile(name))?.message ?? "A template that works"] };

  if (c.overrides) {
    // What the built-in one works out is what builtin() gives, and v-for with a single item is how a template names it.
    const inside = `<template v-for="component in [builtin('${name}', props)]">\n${c.template}\n</template>`;
    const flows = BUILTIN_CATALOGUE.find((b) => b.name === name)!.flow && !breaksAcrossPages(program);
    component.template = flows ? `<div data-flow>\n${inside}\n</div>` : inside;
  }

  const uses = usesOf(program);
  const settings = new Map(ownFields(code).map((f) => [f.key, f.label]));
  const own = new Set(componentNames(code, []).filter((n) => n.startsWith("theme-")));
  const needs = [
    ...[...uses.settings].map((key) => `The theme's setting ${settings.get(key) ?? key} (s.${key}). Make it a property, or write the value`),
    ...(uses.names.has("s") && !uses.settings.size ? ["The theme's settings (s)"] : []),
    ...[...uses.names].filter((n) => THEME_ONLY.has(n) && !c.args.some((a) => a.key === n)).map((n) => (n === "tokens" ? "The theme's values (tokens). theme has the colours, such as theme.primary" : n === "findings" ? "findings, which only a theme has in full. report.findings has them without their texts" : `${n}, which only the templates of a theme can read`)),
    ...[...uses.helpers].filter((h) => (THEME_HELPERS as readonly { syntax: string }[]).some((x) => x.syntax.startsWith(`${h}(`))).map((h) => `The helper ${h}(), which only a theme has`),
    ...[...uses.tags].filter((t) => t.startsWith("theme-")).map((t) => (own.has(t) ? `The theme's component <${t}>. Copy that one too, and use it under its new name` : `The theme's template <${t}>. Write what it draws here instead`)),
    ...[...uses.tags].filter((t) => PRINTS.has(t)).map((t) => `<${t}>, which only works in a theme`),
  ];
  return { component, needs, loses };
}
