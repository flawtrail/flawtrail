import { CompletionItem, CompletionItemKind, Disposable, Hover, languages, MarkdownString, Range, SnippetString, Uri, workspace, commands, type CompletionList, type Position, type TextDocument } from "vscode";
import type { Kit } from "./kit";
import { ownOf } from "./own";
import { Template, type Reference, type Suggestion } from "./suggest";
import type { Themes } from "./watch";

const CSS = "flawtrail-theme-css";
const KINDS: Record<Suggestion["kind"], CompletionItemKind> = { component: CompletionItemKind.Class, tag: CompletionItemKind.Module, attribute: CompletionItemKind.Property, value: CompletionItemKind.EnumMember, field: CompletionItemKind.Field, function: CompletionItemKind.Function, word: CompletionItemKind.Text };

/** Completion and hover in templates, and in what styles.css works out. */
export function templateSupport(kit: Kit, themes: Themes): Disposable {
  let reference: Promise<Reference> | undefined;
  const templateOf = async (doc: TextDocument): Promise<Template | undefined> => {
    const at = themes.file(doc);
    if (!at || !workspace.isTrusted || !/^(?:(?:templates|components)\/[^/]+\.vue|styles\.css)$/.test(at.file)) return undefined;
    reference ??= kit.run<Reference>(["reference", "editor"]).catch((e: unknown) => {
      reference = undefined;
      throw e;
    });
    return new Template(await reference, await ownOf(at.theme), at.file);
  };
  const where = [{ scheme: "file", pattern: "**/{templates,components}/*.vue" }, { scheme: "file", language: CSS }];
  return Disposable.from(
    languages.registerCompletionItemProvider(
      where,
      {
        async provideCompletionItems(doc, position) {
          const found = (await templateOf(doc))?.suggest(doc.getText(), doc.offsetAt(position));
          return found?.list.map((s, i) => itemOf(s, new Range(doc.positionAt(found.from), position), i));
        },
      },
      "<", " ", ":", ".", '"', "'", "{", "(",
    ),
    languages.registerHoverProvider(where, {
      async provideHover(doc, position) {
        const found = (await templateOf(doc))?.about(doc.getText(), doc.offsetAt(position));
        return found && new Hover([new MarkdownString().appendCodeblock(found.title, "text"), new MarkdownString(found.about)], new Range(doc.positionAt(found.from), doc.positionAt(found.to)));
      },
    }),
    ...rightLanguage(themes),
    ...cssSupport(),
  );
}

function itemOf({ label, kind, detail, about, insert }: Suggestion, range: Range, place: number): CompletionItem {
  const item = new CompletionItem({ label, description: detail }, KINDS[kind]);
  item.range = range;
  item.documentation = new MarkdownString(about);
  // In this order, and before what VS Code knows about HTML in general.
  item.sortText = `!${String(place).padStart(4, "0")}`;
  if (insert) {
    item.insertText = new SnippetString(insert.replace(/[$}\\](?!1)/g, "\\$&"));
    if (insert.endsWith('"$1"')) item.command = { command: "editor.action.triggerSuggest", title: "Suggest" };
  }
  return item;
}

/** VS Code takes templates for text, or for whole Vue components, and has errors for every {{ }} in a style sheet. Whoever chooses another language keeps that. */
function rightLanguage(themes: Themes): Disposable[] {
  const seen = new Set<string>();
  const look = (doc: TextDocument) => {
    const file = themes.file(doc)?.file;
    if (!file || seen.has(doc.uri.toString())) return;
    const language = file === "styles.css" ? CSS : /^(?:templates|components)\/[^/]+\.vue$/.test(file) ? "html" : undefined;
    if (!language) return;
    seen.add(doc.uri.toString());
    if (["plaintext", "vue", "css"].includes(doc.languageId)) void languages.setTextDocumentLanguage(doc, language);
  };
  const all = () => workspace.textDocuments.forEach(look);
  all();
  return [workspace.onDidOpenTextDocument(look), themes.onDidChange(all)];
}

/** What VS Code knows about CSS, asked about the same file with something harmless where a theme writes {{ }}. */
function cssSupport(): Disposable[] {
  const SCHEME = "flawtrail-css";
  /** Each version has an address of its own: under one that VS Code knows it still has the text from before. */
  const plain = (doc: TextDocument) => Uri.from({ scheme: SCHEME, path: doc.uri.path, query: String(doc.version) });
  const ask = async <T>(what: string, doc: TextDocument, position: Position, ...more: unknown[]): Promise<T | undefined> => {
    if (/\{\{(?:(?!\}\})[\s\S])*$/.test(doc.getText(new Range(0, 0, position.line, position.character)))) return undefined;
    return commands.executeCommand<T>(what, plain(doc), position, ...more);
  };
  // The first question only wakes it up.
  const wake = (doc: TextDocument) => void (doc.languageId === CSS && workspace.openTextDocument(plain(doc)));
  workspace.textDocuments.forEach(wake);
  return [
    workspace.onDidOpenTextDocument(wake),
    workspace.registerTextDocumentContentProvider(SCHEME, { provideTextDocumentContent: ({ fsPath }) => plainCss(workspace.textDocuments.find((d) => d.languageId === CSS && d.uri.fsPath === fsPath)?.getText() ?? "") }),
    languages.registerCompletionItemProvider(CSS, { provideCompletionItems: (doc, position, _, { triggerCharacter }) => ask<CompletionList>("vscode.executeCompletionItemProvider", doc, position, triggerCharacter) }, ":", "-", "/"),
    languages.registerHoverProvider(CSS, { provideHover: async (doc, position) => (await ask<Hover[]>("vscode.executeHoverProvider", doc, position))?.[0] }),
  ];
}

/** As long as it was, line by line. */
const plainCss = (css: string): string => css.replace(/\{\{[\s\S]*?\}\}/g, (m) => m.replace(/[^\r\n]/g, /^\{\{(?:[#/]|else)/.test(m) ? " " : "x"));
