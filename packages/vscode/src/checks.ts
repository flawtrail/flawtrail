import { createHash } from "node:crypto";
import { join } from "node:path";
import { Diagnostic, DiagnosticSeverity, Disposable, languages, ProgressLocation, Range, Uri, window, workspace, commands, type DiagnosticCollection, type ExtensionContext } from "vscode";
import { KitError, Stopped, type Kit } from "./kit";
import { pageProblemsOf, problemsOf, progressOf, summary, type Check, type Problem } from "./problems";
import { sheetsPage } from "./pages";
import type { Reports } from "./reports";
import { inside, isPart } from "./themes";
import { watchTheme, type Themes } from "./watch";

const LEVELS = { error: DiagnosticSeverity.Error, warning: DiagnosticSeverity.Warning, information: DiagnosticSeverity.Information };
/** Long enough for an editor that saves several files, or an agent that writes them. */
const PAUSE = 300;

/** Says what is wrong with a theme: whenever it changes, and on all of its pages when somebody asks. */
export class Checks extends Disposable {
  readonly #kit: Kit;
  readonly #reports: Reports;
  readonly #pictures: string;
  readonly #quick = languages.createDiagnosticCollection("flawtrail");
  /** These stay until all pages are checked again: they are a list to work through. */
  readonly #pages = languages.createDiagnosticCollection("flawtrail-pages");
  readonly #watched = new Map<string, { again: () => void; stop: Disposable }>();

  constructor(kit: Kit, themes: Themes, reports: Reports, context: ExtensionContext) {
    const parts: { dispose(): unknown }[] = [];
    super(() => parts.forEach((p) => void p.dispose()));
    this.#kit = kit;
    this.#reports = reports;
    this.#pictures = (context.storageUri ?? context.globalStorageUri).fsPath;
    const look = () => workspace.textDocuments.forEach((doc) => this.#open(themes.around(doc.uri)));
    parts.push(
      this.#quick,
      this.#pages,
      { dispose: () => this.#watched.forEach((w) => void w.stop.dispose()) },
      workspace.onDidOpenTextDocument((doc) => this.#open(themes.around(doc.uri))),
      workspace.onDidSaveTextDocument((doc) => this.#watched.get(themes.around(doc.uri) ?? "")?.again()),
      workspace.onDidGrantWorkspaceTrust(look),
      themes.onDidChange(() => {
        for (const [theme, { stop }] of this.#watched) {
          if (themes.all.includes(theme)) continue;
          stop.dispose();
          this.#watched.delete(theme);
          this.#show(this.#quick, theme, []);
          this.#show(this.#pages, theme, []);
        }
        look();
      }),
    );
    look();
  }

  /** From the first time somebody opens a file of it, a theme is checked after every change. */
  #open(theme: string | undefined): void {
    if (!theme || !workspace.isTrusted || this.#watched.has(theme)) return;
    let timer: NodeJS.Timeout | undefined;
    let running = false;
    let waiting = false;
    const run = async () => {
      // Never two at once: one that comes meanwhile starts when this one is done.
      if (running) return void (waiting = true);
      running = true;
      await this.#check(theme);
      running = false;
      if (waiting) void run();
      waiting = false;
    };
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void run(), PAUSE);
    };
    const watcher = watchTheme(theme, (file) => isPart(file) && again());
    this.#watched.set(theme, { again, stop: Disposable.from(watcher, { dispose: () => clearTimeout(timer) }) });
    void run();
  }

  async #check(theme: string): Promise<void> {
    const problems = await this.#kit.run<Check>(["check", theme]).then(problemsOf, (e: unknown) => (e instanceof Stopped ? undefined : [said(e)]));
    if (problems && this.#watched.has(theme)) this.#show(this.#quick, theme, problems);
  }

  async allPages(theme: string): Promise<void> {
    const pictures = join(this.#pictures, "pages", createHash("sha256").update(theme).digest("hex").slice(0, 16));
    const found = await window.withProgress({ location: ProgressLocation.Notification, title: `Checking all pages of ${workspace.asRelativePath(theme)}`, cancellable: true }, async (progress, token) => {
      const stop = new AbortController();
      token.onCancellationRequested(() => stop.abort());
      const told = (line: string) => {
        const p = progressOf(line);
        if (p) progress.report({ message: p.message, increment: 100 / p.of });
      };
      return this.#kit.run<Check>(["check", theme, "--visual", `--out=${pictures}`, ...this.#reports.args(theme)], { signal: stop.signal, told });
    });
    if (!found.visual) {
      this.#show(this.#quick, theme, problemsOf(found));
      return askForProblems(window.showErrorMessage(`${found.theme} doesn't work yet. Put its problems right first.`, SHOW_PROBLEMS));
    }
    const problems = pageProblemsOf(found);
    this.#show(this.#pages, theme, problems);
    const show = problems.some((p) => p.level === "warning") ? window.showWarningMessage : window.showInformationMessage;
    const chosen = await show(summary(found), SHOW_PAGES, ...(problems.length ? [SHOW_PROBLEMS] : []));
    if (chosen === SHOW_PAGES) showSheets(found, pictures);
    else await askForProblems(Promise.resolve(chosen));
  }

  #show(collection: DiagnosticCollection, theme: string, problems: Problem[]): void {
    collection.forEach((uri) => {
      if (inside(theme, uri.fsPath)) collection.delete(uri);
    });
    const files = new Map<string, Diagnostic[]>();
    for (const p of problems) {
      // A theme can write anything where the kit looks for the line that drew something.
      const path = join(theme, p.file);
      const file = inside(theme, path) ? path : join(theme, "theme.json");
      const d = new Diagnostic(rangeOf(file, p), p.message, LEVELS[p.level]);
      d.source = "Flawtrail";
      d.code = p.kind;
      files.set(file, [...(files.get(file) ?? []), d]);
    }
    for (const [file, list] of files) collection.set(Uri.file(file), list);
  }
}

const SHOW_PAGES = "Show Pages";
const SHOW_PROBLEMS = "Show Problems";
async function askForProblems(chosen: Thenable<string | undefined>): Promise<void> {
  if ((await chosen) === SHOW_PROBLEMS) await commands.executeCommand("workbench.actions.view.problems");
}

const said = (e: unknown): Problem => ({ file: "theme.json", line: 0, column: 0, level: "error", message: e instanceof KitError ? e.message : `The theme kit didn't start: ${String(e)}` });

/** From there to the end of the line, when it is open. */
function rangeOf(file: string, { line, column }: Problem): Range {
  const doc = workspace.textDocuments.find((d) => d.uri.scheme === "file" && d.uri.fsPath === file);
  if (!doc || line >= doc.lineCount) return new Range(line, column, line, column + 1000);
  const { firstNonWhitespaceCharacterIndex, range } = doc.lineAt(line);
  const from = Math.max(column, firstNonWhitespaceCharacterIndex);
  return new Range(line, from < range.end.character ? from : firstNonWhitespaceCharacterIndex, line, range.end.character);
}

function showSheets({ theme, visual }: Check, folder: string): void {
  const panel = window.createWebviewPanel("flawtrail.pages", `${theme}: all pages`, window.activeTextEditor?.viewColumn ?? 1, { localResourceRoots: [Uri.file(folder)] });
  const sheets = visual!.reports.flatMap((r) => r.sheets.map((s, i) => ({ title: `${r.report}, ${r.pages} ${r.pages === 1 ? "page" : "pages"}${r.sheets.length > 1 ? ` (${i + 1} of ${r.sheets.length})` : ""}`, src: `${panel.webview.asWebviewUri(Uri.file(s)).toString()}?${Date.now()}` })));
  panel.webview.html = sheetsPage(theme, panel.webview.cspSource, sheets);
}
