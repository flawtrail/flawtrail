import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CompletionItem, Diagnostic, Disposable, Hover, languages, MarkdownString, Range, SnippetString, workspace, type TextDocument } from "vscode";
import { getLanguageService, InsertTextFormat, MarkupKind, TextDocument as Text, type CompletionItem as Found, type MarkedString, type MarkupContent } from "vscode-json-languageservice";
import { hasSchema, namesItsSchema, schemaAt, SCHEMAS } from "./schemas";
import type { Themes } from "./watch";

const PAUSE = 300;

/** The kit's schemas for the JSON files of a theme, and of nothing else. VS Code can only give one to a name, and other projects have a theme.json too. */
export function jsonSupport(schemas: string, themes: Themes): Disposable {
  const service = getLanguageService({ schemaRequestService: (address) => readFile(join(schemas, `${schemaAt(address)}.schema.json`), "utf8") });
  service.configure({ schemas: Object.entries(SCHEMAS).map(([name, file]) => ({ uri: `flawtrail:/${name}`, fileMatch: [file] })) });
  const about = (doc: TextDocument) => {
    if (!hasSchema(themes.file(doc)?.file) || namesItsSchema(doc.getText(), workspace.getConfiguration("json.schemaDownload"))) return undefined;
    const text = Text.create(doc.uri.toString(), "json", doc.version, doc.getText());
    return { text, json: service.parseJSONDocument(text) };
  };

  const wrong = languages.createDiagnosticCollection("flawtrail-json");
  const timers = new Map<string, NodeJS.Timeout>();
  // While somebody types. Once it is saved the kit says it, and more.
  const validate = async (doc: TextDocument) => {
    const it = doc.isDirty ? about(doc) : undefined;
    const found = it ? await service.doValidation(it.text, it.json, { schemaValidation: "warning", schemaRequest: "ignore" }) : [];
    if (doc.isDirty) wrong.set(doc.uri, found.filter((d) => d.severity !== 1).map((d) => Object.assign(new Diagnostic(rangeOf(d.range), typeof d.message === "string" ? d.message : d.message.value, 1), { source: "Flawtrail" })));
  };
  const selector = [{ scheme: "file", language: "json" }, { scheme: "file", language: "jsonc" }];

  return Disposable.from(
    wrong,
    { dispose: () => timers.forEach((t) => clearTimeout(t)) },
    workspace.onDidChangeTextDocument(({ document: doc }) => {
      if (!hasSchema(themes.file(doc)?.file)) return;
      clearTimeout(timers.get(doc.uri.toString()));
      timers.set(doc.uri.toString(), setTimeout(() => void validate(doc), PAUSE));
    }),
    workspace.onDidSaveTextDocument((doc) => wrong.delete(doc.uri)),
    workspace.onDidCloseTextDocument((doc) => wrong.delete(doc.uri)),
    languages.registerCompletionItemProvider(
      selector,
      {
        async provideCompletionItems(doc, position) {
          const it = about(doc);
          const found = it && (await service.doComplete(it.text, position, it.json));
          return found?.items.filter((i) => i.label !== "$schema").map(itemOf);
        },
      },
      '"', " ", ":",
    ),
    languages.registerHoverProvider(selector, {
      async provideHover(doc, position) {
        const it = about(doc);
        const found = it && (await service.doHover(it.text, position, it.json));
        return found && new Hover([found.contents].flat().map(markdown), found.range && rangeOf(found.range));
      },
    }),
  );
}

type Lines = { start: { line: number; character: number }; end: { line: number; character: number } };
const rangeOf = ({ start, end }: Lines) => new Range(start.line, start.character, end.line, end.character);
const markdown = (c: MarkupContent | MarkedString) => new MarkdownString(typeof c === "string" ? c : c.value);

/** The protocol counts kinds from 1, and VS Code from 0. */
function itemOf(found: Found): CompletionItem {
  const item = new CompletionItem(found.label, found.kind && found.kind - 1);
  const { documentation: about, textEdit: edit } = found;
  item.detail = found.detail;
  item.documentation = typeof about === "object" && about.kind === MarkupKind.Markdown ? new MarkdownString(about.value) : typeof about === "object" ? about.value : about;
  item.filterText = found.filterText;
  item.sortText = found.sortText;
  const insert = edit?.newText ?? found.insertText ?? found.label;
  item.insertText = found.insertTextFormat === InsertTextFormat.Snippet ? new SnippetString(insert) : insert;
  if (edit && "range" in edit) item.range = rangeOf(edit.range);
  return item;
}
