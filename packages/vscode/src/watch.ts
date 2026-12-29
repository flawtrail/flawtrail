import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { commands, Disposable, EventEmitter, RelativePattern, Uri, window, workspace, type TextDocument } from "vscode";
import { inside, isPart, isThemeJson, themeAround } from "./themes";

/** The themes in the open folders, at any depth. In a folder whose name starts with a dot are copies that a program made. */
export class Themes extends Disposable {
  readonly #found = new Set<string>();
  readonly #changed = new EventEmitter<void>();
  readonly onDidChange = this.#changed.event;

  constructor() {
    const parts: Disposable[] = [];
    super(() => parts.forEach((p) => void p.dispose()));
    const watcher = workspace.createFileSystemWatcher("**/theme.json");
    parts.push(
      this.#changed,
      watcher,
      watcher.onDidCreate((uri) => this.#look([uri])),
      watcher.onDidChange((uri) => this.#look([uri])),
      watcher.onDidDelete((uri) => this.#forget(uri)),
      workspace.onDidChangeWorkspaceFolders(() => this.find()),
    );
  }

  get all(): string[] {
    return [...this.#found].sort();
  }

  async find(): Promise<void> {
    this.#found.clear();
    await this.#look(await workspace.findFiles("**/theme.json", "{**/node_modules/**,**/.*/**}", 1000));
  }

  /** The theme that a file is in. */
  around(uri: Uri | undefined): string | undefined {
    return uri?.scheme === "file" ? themeAround(this.#found, uri.fsPath) : undefined;
  }

  /** The theme that a document is in, with its path there. */
  file(doc: TextDocument): { theme: string; file: string } | undefined {
    const theme = this.around(doc.uri);
    const file = theme && inside(theme, doc.uri.fsPath);
    return file ? { theme: theme!, file } : undefined;
  }

  /** The one a command is about: where it was pressed, what is open, the only one there is, or the one somebody chooses. */
  async choose(uri?: Uri): Promise<string | undefined> {
    const known = this.around(uri) ?? this.around(window.activeTextEditor?.document.uri) ?? (this.all.length === 1 ? this.all[0] : undefined);
    if (known) return known;
    const items = this.all.map((path) => ({ label: workspace.asRelativePath(path), path }));
    return (await window.showQuickPick(items, { placeHolder: "Which theme?" }))?.path;
  }

  async #look(uris: Uri[]): Promise<void> {
    for (const uri of uris) {
      if (!isPart(workspace.asRelativePath(uri, false))) continue;
      const text = await workspace.fs.readFile(uri).then((b) => new TextDecoder().decode(b), () => "");
      // Once a theme it stays one while its file is there, also when that is empty for a moment.
      if (isThemeJson(text)) this.#found.add(Uri.joinPath(uri, "..").fsPath);
    }
    this.#tell();
  }

  #forget(uri: Uri): void {
    if (this.#found.delete(Uri.joinPath(uri, "..").fsPath)) this.#tell();
  }

  #tell(): void {
    void commands.executeCommand("setContext", "flawtrail.hasThemes", this.#found.size > 0);
    void commands.executeCommand("setContext", "flawtrail.themes", this.all);
    void commands.executeCommand("setContext", "flawtrail.themeFolders", this.all.flatMap((t) => [t, ...["templates", "components", "assets"].map((part) => join(t, part))]));
    this.#changed.fire();
  }
}

/** What the theme calls itself. */
export async function nameOf(theme: string): Promise<string | undefined> {
  const text = await readFile(join(theme, "theme.json"), "utf8").catch(() => "");
  const [, name] = /"name"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(text) ?? [];
  try {
    return name && (JSON.parse(`"${name}"`) as string).slice(0, 60);
  } catch {
    return undefined;
  }
}

/** Hears about every change in a theme, whoever made it. */
export function watchTheme(theme: string, changed: (file: string) => void): Disposable {
  const watcher = workspace.createFileSystemWatcher(new RelativePattern(Uri.file(theme), "**/*"));
  const heard = (uri: Uri) => {
    const file = inside(theme, uri.fsPath);
    if (file) changed(file);
  };
  return Disposable.from(watcher, watcher.onDidCreate(heard), watcher.onDidChange(heard), watcher.onDidDelete(heard));
}
