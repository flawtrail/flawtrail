import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { isState, isWish, NOTHING, type Request, type Source, type State } from "@flawtrail/theme-kit/inspection";
import { commands, Disposable, OverviewRulerLane, Position, Range, Selection, TabInputWebview, TextEditorRevealType, TextEditorSelectionChangeKind, ThemeColor, Uri, ViewColumn, window, workspace, type TextDocument, type TextEditor, type TextEditorDecorationType, type WebviewView } from "vscode";
import { openingTag } from "./cursor";
import { inspectorPage } from "./pages";
import { inside } from "./themes";
import type { Themes } from "./watch";

/** The files of a theme that something on a page can come from. */
const KNOWN = /^(?:(?:templates|components)\/\w[\w.-]*\.vue|styles\.css)$/;
const TEMPLATE = /^(?:templates|components)\/[^/]+(?<!\.docx)\.vue$/;

interface Preview {
  name: string;
  state: State;
  ask: (r: Request) => void;
}

/**
 * What somebody selects in a preview, in the code and in a panel below it. The page of a preview
 * works out everything there is to say (packages/theme-kit/page/inspector); here it is only shown.
 */
export class Inspector extends Disposable {
  /** By the folder of the theme. */
  readonly #previews = new Map<string, Preview>();
  readonly #themes: Themes;
  readonly #files: Uri;
  readonly #mark: TextEditorDecorationType;
  /** The preview that the panel is about: the one that somebody used last. */
  #current: string | undefined;
  #view: WebviewView | undefined;
  #asking: NodeJS.Timeout | undefined;
  #going = 0;

  constructor(themes: Themes, extension: Uri) {
    const parts: Disposable[] = [];
    super(() => (clearTimeout(this.#asking), parts.forEach((p) => void p.dispose())));
    this.#themes = themes;
    this.#files = Uri.joinPath(extension, "panel");
    this.#mark = window.createTextEditorDecorationType({
      isWholeLine: true,
      backgroundColor: new ThemeColor("flawtrail.inspectedBackground"),
      border: "1px solid",
      borderColor: new ThemeColor("flawtrail.inspectedBorder"),
      // The line of the cursor can look the same.
      gutterIconPath: Uri.joinPath(extension, "inspected.svg"),
      gutterIconSize: "contain",
      overviewRulerColor: new ThemeColor("flawtrail.inspectedBorder"),
      overviewRulerLane: OverviewRulerLane.Center,
    });
    parts.push(
      this.#mark,
      window.registerWebviewViewProvider("flawtrail.inspector", { resolveWebviewView: (view) => this.#fill(view) }),
      window.onDidChangeVisibleTextEditors(() => this.#paint()),
      workspace.onDidSaveTextDocument(() => this.#paint()),
      window.onDidChangeTextEditorSelection(({ textEditor, kind, selections }) => {
        // Only what somebody does there: what is shown here moves the cursor too.
        if (kind === TextEditorSelectionChangeKind.Mouse || kind === TextEditorSelectionChangeKind.Keyboard) this.#asked(textEditor.document, selections[0]!.active.line + 1);
      }),
    );
  }

  /** A preview that opens. `ask` reaches its page, and `heard` is for all that comes from there. */
  join(theme: string, name: string, ask: Preview["ask"]): { heard: (message: unknown) => void; leave: () => void } {
    const preview: Preview = { name, ask, state: NOTHING };
    this.#previews.set(theme, preview);
    this.#current ??= theme;
    this.#count();
    return {
      heard: (message) => {
        if (isState(message) && this.#previews.get(theme) === preview) this.#heard(theme, preview, message);
      },
      leave: () => {
        if (this.#previews.get(theme) !== preview) return;
        this.#previews.delete(theme);
        if (this.#current === theme) this.#current = [...this.#previews.keys()].at(-1);
        this.#count();
      },
    };
  }

  #heard(theme: string, preview: Preview, state: State): void {
    const before = preview.state;
    preview.state = state;
    if (state.because === "person" || (state.inspecting && !before.inspecting)) this.#current = theme;
    // Opens the panel, and leaves the keyboard where it is.
    if (state.inspecting && !before.inspecting) void commands.executeCommand("flawtrail.inspector.focus", { preserveFocus: true });
    this.#tell();
    const source = state.selected?.source;
    // Not when it came from the code, or that would move under somebody's hands.
    if (source && state.because === "person") void this.#goTo(theme, source, false);
  }

  /** The panel is there as long as there is a preview. */
  #count(): void {
    void commands.executeCommand("setContext", "flawtrail.previewing", this.#previews.size > 0);
    this.#tell();
  }

  /** Shows all of it again. */
  #tell(): void {
    const preview = this.#previews.get(this.#current ?? "");
    if (this.#view) this.#view.description = this.#previews.size > 1 ? preview?.name : undefined;
    void this.#view?.webview.postMessage({ say: "show", name: preview?.name ?? null, state: preview?.state ?? NOTHING });
    this.#paint();
  }

  #fill(view: WebviewView): void {
    this.#view = view;
    const { webview } = view;
    const at = (file: string) => webview.asWebviewUri(Uri.joinPath(this.#files, file)).toString();
    webview.options = { enableScripts: true, localResourceRoots: [this.#files] };
    webview.html = inspectorPage(webview.cspSource, at("panel.js"), at("panel.css"));
    webview.onDidReceiveMessage((wish: unknown) => {
      if (!isWish(wish)) return;
      if (wish.say === "ready") return this.#tell();
      const theme = this.#current;
      const preview = theme && this.#previews.get(theme);
      if (!preview) return;
      if (wish.say === "open") void this.#goTo(theme, wish.source, true);
      else preview.ask(wish);
    });
    view.onDidDispose(() => (this.#view = undefined));
  }

  /** The cursor is on a line: what does that draw? */
  #asked(doc: TextDocument, line: number): void {
    clearTimeout(this.#asking);
    const at = this.#themes.file(doc);
    const preview = at && this.#previews.get(at.theme);
    // The pages show what was saved, where its lines were then.
    if (!preview?.state.inspecting || doc.isDirty || !TEMPLATE.test(at!.file)) return;
    this.#asking = setTimeout(() => {
      this.#current = at!.theme;
      preview.ask({ say: "line", file: at!.file, line });
    }, 150);
  }

  /** The selected line, wherever its file is open. */
  #paint(): void {
    for (const editor of window.visibleTextEditors) {
      const { document } = editor;
      const at = this.#themes.file(document);
      const state = at && this.#previews.get(at.theme)?.state;
      const source = state?.inspecting && state.selected?.source?.file === at!.file ? state.selected.source : undefined;
      // While somebody writes, the mark moves along by itself.
      if (source && document.isDirty) continue;
      editor.setDecorations(this.#mark, source ? [rangeOf(document, source)] : []);
    }
  }

  /** The line in the editors that are open. `focus`: somebody wants to be there. */
  async #goTo(theme: string, source: Source, focus: boolean): Promise<void> {
    const mine = ++this.#going;
    const uri = await fileOf(theme, source.file);
    const document = uri && (await workspace.openTextDocument(uri).then((d) => d, () => undefined));
    // Something else was selected meanwhile.
    if (!document || mine !== this.#going) return;
    const range = rangeOf(document, source);
    let editor = window.visibleTextEditors.find((e) => e.document === document);
    if (!editor || focus) editor = await window.showTextDocument(document, { viewColumn: editor?.viewColumn ?? columnForCode(theme), preserveFocus: !focus, preview: true, ...(focus && { selection: new Selection(range.start, range.start) }) });
    editor.revealRange(range, TextEditorRevealType.InCenterIfOutsideViewport);
    this.#paint();
  }
}

/** A file of the theme that is really in its folder, whatever a message says. */
async function fileOf(theme: string, file: string): Promise<Uri | undefined> {
  if (!KNOWN.test(file)) return undefined;
  const path = join(theme, file);
  const [real, folder] = await Promise.all([realpath(path), realpath(theme)]).catch(() => []);
  return real && folder && inside(folder, real) !== undefined ? Uri.file(path) : undefined;
}

/** The opening tag that begins there, or the line. */
function rangeOf(document: TextDocument, { line, column }: Source): Range {
  const start = document.validatePosition(new Position(Math.max(0, line - 1), Math.max(0, column - 1)));
  const text = document.getText();
  const from = document.offsetAt(start);
  return new Range(start, text[from] === "<" ? document.positionAt(openingTag(text, from)) : document.lineAt(start.line).range.end);
}

/** Where the code is, so that it doesn't cover the preview. */
function columnForCode(theme: string): ViewColumn {
  const editors = window.visibleTextEditors.filter((e): e is TextEditor & { viewColumn: ViewColumn } => e.viewColumn !== undefined);
  const near = editors.find((e) => inside(theme, e.document.uri.fsPath) !== undefined) ?? editors[0];
  const free = window.tabGroups.all.find((g) => !(g.activeTab?.input instanceof TabInputWebview));
  return near?.viewColumn ?? free?.viewColumn ?? ViewColumn.Beside;
}
