import { SAMPLE_DOCUMENT, SAMPLE_META, argDefault, emptyReportData, resolveProps, sampleReport, themeComponents, type ComponentArg, type DocNode, type ThemeComponent, type ThemeCode, type ThemeTokens } from "@flawtrail/core";
import { createRenderContext, type ComponentDef, type OutputFormat } from "../context";
import type { At, PNode, Program } from "../custom/compile";
import { Budget, TemplateRuntimeError } from "../custom/evaluate";
import { MAX_CHECK_MS, MAX_COMPONENT_DEPTH } from "../custom/limits";
import { ThemeTemplateError } from "../custom/runtime";
import type { PageInfo } from "../layout/paginate";
import { renderCssProgram } from "./css-template";
import { compileTheme, componentFile, inWord, renderTemplate, renderThemeComponent, templateEnvFor, type CompiledTheme, type ThemeIssue } from "./program";
import { buildThemeScope, findingScope } from "./scope";

// What is wrong with a theme's code, before a report is printed with it.

/** Properties as somebody can leave or fill them, besides how a component comes. */
const FILLED: [what: string, value: (a: ComponentArg) => unknown][] = [
  ["with its properties as they come", argDefault],
  ["with nothing filled in", (a) => (a.kind === "number" ? (a.min ?? 0) : a.kind === "rows" ? [] : a.kind === "boolean" ? false : "")],
  ["with a lot filled in", (a) => (a.kind === "number" ? (a.max ?? 1_000_000) : a.kind === "rows" ? rows(a, 30) : a.kind === "boolean" ? true : a.kind === "select" ? a.options?.at(-1)?.value : a.kind === "date" ? "2026-02-28" : a.kind === "color" ? "#123456" : LONG)],
  ["with a row that has nothing in it", (a) => (a.kind === "rows" ? [{}] : argDefault(a))],
];
const LONG = "A longer text than anybody would write here, with <b>signs</b> & more. ".repeat(12);
const rows = (a: ComponentArg, n: number) => Array.from({ length: n }, (_, i) => Object.fromEntries((a.columns ?? []).map((c) => [c.key, c.kind === "number" ? (i * 7) % 11 : c.kind === "select" ? c.options?.[i % c.options.length]?.value : c.kind === "date" ? "2026-02-28" : c.kind === "color" ? "#123456" : `Text ${i} ${LONG.slice(0, i * 4)}`])));

function* nodesIn(nodes: PNode[]): Generator<PNode> {
  for (const n of nodes) {
    yield n;
    if (n.t === "el" || n.t === "frag" || n.t === "engine") yield* nodesIn(n.children);
    if (n.t === "for") yield* nodesIn([n.body]);
    if (n.t === "if") yield* nodesIn(n.branches.map((b) => b.node));
  }
}

/** Components of the theme that end up in themselves, or in too many others. They would only fail in a report that has them. */
function nestingIssues(components: ThemeComponent[], { programs }: CompiledTheme, format: OutputFormat): ThemeIssue[] {
  const file = (name: string) => (format === "docx" && programs[inWord(name)] ? inWord(name) : name);
  const byTag = new Map(components.map((c) => [c.tag, c]));
  /** The theme's components that a file has in it, also by way of the theme's templates. */
  const uses = new Map<string, Map<string, { file: string; at: At }>>();
  const usesOf = (start: string) => {
    let found = uses.get(start);
    if (found) return found;
    uses.set(start, (found = new Map()));
    const files = new Set([start]);
    for (const f of files) {
      for (const n of nodesIn((programs[f] as Program | undefined)?.nodes ?? [])) {
        if (n.t === "partial") files.add(file(n.name));
        if (n.t === "cmp" && byTag.has(n.name) && !found.has(n.name)) found.set(n.name, { file: f, at: n.at });
      }
    }
    return found;
  };
  const issues = new Map<string, ThemeIssue>();
  const follow = (names: string[]) => {
    const { name } = byTag.get(names.at(-1)!)!;
    for (const [tag, { file: f, at }] of usesOf(componentFile(format === "docx" && programs[componentFile(inWord(name))] ? inWord(name) : name))) {
      const again = names.includes(tag);
      if (again && byTag.get(tag)!.overrides) continue;
      if (!again && names.length < MAX_COMPONENT_DEPTH) {
        follow([...names, tag]);
        continue;
      }
      const way = names.slice(again ? names.indexOf(tag) + 1 : 1).map((n) => `<${n}>`).join(", ");
      const message = again ? `<${tag}> can't contain itself${way && `. It has ${way}, which has it again`}` : `Components are nested too deeply (limit ${MAX_COMPONENT_DEPTH}): <${tag}> is in <${names.toReversed().join("> in <")}>`;
      issues.set(`${f} ${tag}`, { file: f, line: at[0], column: at[1], message });
    }
  };
  for (const c of components) follow([c.tag]);
  return [...issues.values()];
}

/** Whether Word can get something else than a page does. */
const differsInWord = (code: ThemeCode) =>
  Object.keys(code.templates).some((n) => n.endsWith(".docx")) || Object.values(code.components ?? {}).some((c) => c.docx !== undefined) || [...Object.values(code.templates), ...Object.values(code.components ?? {}).map((c) => c.template)].some((t) => /\boutput\b/.test(t));

/**
 * Everything wrong with a theme's code: what doesn't compile, and what fails
 * when the templates and components run over a sample report and over one
 * without findings, and the components with odd properties too.
 */
export function checkThemeCode(tokens: ThemeTokens, componentNames: string[]): ThemeIssue[] {
  const code = tokens.code;
  if (!code) return [];
  const compiled = compileTheme(code, { componentNames });
  if (compiled.issues.length) return compiled.issues;
  const issues: ThemeIssue[] = [];
  const own = themeComponents(code);
  const formats: OutputFormat[] = differsInWord(code) ? ["pdf", "docx"] : ["pdf"];
  for (const format of formats) issues.push(...nestingIssues(own, compiled, format));
  if (issues.length) return issues.filter((x, i) => issues.findIndex((y) => y.file === x.file && y.message === x.message) === i);

  // Nothing is mounted here, so a component only needs its name.
  const names = new Set([...componentNames, ...own.map((c) => c.tag)]);
  const components = [...names].map((name): ComponentDef => ({ name, label: name, description: "", icon: "puzzle", category: "Custom", inline: false, args: [], component: {} }));
  const seen = new Set<string>();
  // One time limit for all of it: this runs on the server.
  const latest = Date.now() + MAX_CHECK_MS;
  const run = (what: string[], file: string, f: (budget: Budget) => void) => {
    try {
      f(new Budget(latest));
    } catch (err) {
      const where = err instanceof ThemeTemplateError ? err.file : file;
      const text = err instanceof TemplateRuntimeError || err instanceof RangeError ? err.message : String((err as Error)?.message ?? err);
      if (seen.has(where + text)) return;
      seen.add(where + text);
      const [line, column] = err instanceof ThemeTemplateError ? err.at : [1, 1];
      const when = what.filter(Boolean).join(", ");
      issues.push({ file: where, line, column, message: `${text}${when && ` (${when})`}` });
    }
  };
  for (const format of formats) {
    for (const [report, doc, which] of [
      [sampleReport(tokens), SAMPLE_DOCUMENT, ""],
      [emptyReportData(), { type: "doc", content: [] } as DocNode, "in a report without findings"],
    ] as const) {
      const what = [which, format === "docx" ? "in Word" : ""];
      const ctx = createRenderContext({ tokens, meta: { ...SAMPLE_META }, report, components, format });
      const root = buildThemeScope(ctx, doc);
      const page: PageInfo = { index: 1, kind: "body", number: 1, total: 3 };
      const has = (name: string) => code.templates[name] !== undefined || (format === "docx" && code.templates[inWord(name)] !== undefined);
      if (has("document")) run(what, "document", (budget) => renderTemplate("document", { ctx, doc, root, budget }));
      for (const name of ["header", "footer", "background"]) {
        if (has(name)) run(what, name, (budget) => renderTemplate(name, { ctx, doc, page, root: { ...root, page }, budget }));
      }
      if (has("finding")) {
        for (const f of report.findings) run(what, "finding", (budget) => renderTemplate("finding", { ctx, doc: null, root: { ...root, finding: findingScope(f, ctx) }, budget }));
      }
      for (const c of own) {
        for (const [filled, value] of c.args.length ? FILLED : FILLED.slice(0, 1)) {
          const values = resolveProps(c.args, Object.fromEntries(c.args.map((a) => [a.key, value(a)])));
          run([filled === FILLED[0]![0] ? "" : filled, ...what], componentFile(c.name), (budget) => renderThemeComponent(c, code, { values, ctx, around: { names: [], budget } }));
        }
      }
      run(what, "styles.css", (budget) => renderCssProgram(compiled.styles!, root, templateEnvFor({ ctx, doc, root, budget })));
    }
  }
  return issues;
}
