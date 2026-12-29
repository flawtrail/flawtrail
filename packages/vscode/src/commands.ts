import { readdir, readFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { commands, Disposable, env, ProgressLocation, Uri, window, workspace } from "vscode";
import type { Checks } from "./checks";
import { Stopped, type Kit } from "./kit";
import type { Previews } from "./preview";
import type { Reports } from "./reports";
import { folderName, inside } from "./themes";
import type { Themes } from "./watch";

interface Parts {
  kit: Kit;
  themes: Themes;
  reports: Reports;
  previews: Previews;
  checks: Checks;
  /** The themes that come with the kit. */
  shipped: string;
}

export function registerCommands({ kit, themes, reports, previews, checks, shipped }: Parts): Disposable {
  /** A command about one theme: the one it was pressed on, or the one that is open. */
  const onTheme = (name: string, work: (theme: string) => Promise<unknown>) => command(name, async (uri) => {
    const theme = await themes.choose(uri);
    if (theme) await work(theme);
  });

  const make = (format: "pdf" | "docx", what: string) => async (theme: string) => {
    const to = await window.showSaveDialog({ defaultUri: beside(theme, `${basename(theme)}.${format}`), filters: { [what]: [format] } });
    if (!to) return;
    await busy(`Making ${basename(to.fsPath)}`, (signal) => kit.run(["render", theme, `--format=${format}`, `--out=${to.fsPath}`, ...reports.args(theme)], { signal }));
    const own = reports.of(theme);
    if ((await window.showInformationMessage(`${basename(to.fsPath)} is ready, with ${own ? basename(own) : "a made-up report of 5 findings"}.`, "Open")) === "Open") await env.openExternal(to);
  };

  /** A report of one's own, to see a theme with what it will be used for. */
  const chooseReport = async (theme: string) => {
    const MADE_UP = "Made-up reports";
    const from = await window.showQuickPick(
      [
        { label: MADE_UP, detail: "With 0, 5, 50 or 200 findings" },
        { label: "A file of your own…", detail: "A report written as JSON, by you or by an agent" },
      ],
      { title: "Report", placeHolder: "Show the theme with" },
    );
    if (!from) return;
    if (from.label === MADE_UP) return reports.choose(theme, undefined);
    const now = reports.of(theme);
    const [file] = (await window.showOpenDialog({ title: "Choose a report", openLabel: "Choose", defaultUri: now ? Uri.file(now) : Uri.file(dirname(theme)), filters: { Report: ["json"] } })) ?? [];
    if (file) await reports.choose(theme, file.fsPath);
  };

  const pack = async (theme: string) => {
    const to = await window.showSaveDialog({ defaultUri: beside(theme, `${basename(theme)}.flawtrail-theme.json`), filters: { "Flawtrail theme": ["json"] } });
    if (!to) return;
    await busy(`Packing ${basename(theme)}`, (signal) => kit.run(["pack", theme, `--out=${to.fsPath}`], { signal }));
    if ((await window.showInformationMessage(`${basename(to.fsPath)} is ready. In Flawtrail, choose Settings, Report themes, Import. The file is ${to.fsPath}.`, "Show in Folder")) === "Show in Folder") await commands.executeCommand("revealFileInOS", to);
  };

  const newTheme = async () => {
    const from = await window.showQuickPick(
      [{ label: "A small theme", detail: "With a cover, contents and a footer to start from", id: "" }, ...(await shippedThemes(shipped)).map((t) => ({ label: t.name, detail: t.description, id: t.id }))],
      { title: "New theme", placeHolder: "Start from", matchOnDetail: true },
    );
    if (!from) return;
    const ask = (prompt: string, placeHolder: string, check?: (said: string) => string | undefined) => window.showInputBox({ title: "New theme", prompt, placeHolder, ignoreFocusOut: true, validateInput: (said) => check?.(said.trim()) });
    const name = await ask("What is the theme called?", "Kelpie Pay", (said) => (said ? undefined : "Give it a name."));
    if (name === undefined) return;
    const company = await ask("Your company, on the cover and at the foot of every page. Leave it empty for a made-up one.", "Kelpie Pay AS");
    if (company === undefined) return;
    const colour = await ask("Its main colour. Leave it empty to keep the one it has.", "#1f5a6e", (said) => (!said || /^#?(?:[0-9a-f]{3}){1,2}$/i.test(said) ? undefined : "Write it as #1f5a6e."));
    if (colour === undefined) return;
    const folder = await newFolder(folderName(name));
    if (!folder) return;
    const given = Object.entries({ name, company, colour, from: from.id }).flatMap(([key, value]) => (value.trim() ? [`--${key}=${value.trim()}`] : []));
    // Without the line for the schemas: VS Code would ask whether it may load what is here already.
    await busy(`Making ${name.trim()}`, (signal) => kit.run(["init", folder, "--no-schema", ...given], { signal }));
    await show(folder);
  };

  const openThemeFile = async (uri?: Uri) => {
    const file = uri ?? (await window.showOpenDialog({ title: "Open a theme file as a folder", openLabel: "Open", filters: { "Flawtrail theme": ["json"] } }))?.[0];
    if (!file) return;
    const folder = await newFolder(basename(file.fsPath).replace(/(?:\.(?:flawtrail|report)-theme)?\.json$/, ""));
    if (!folder) return;
    await busy(`Opening ${basename(file.fsPath)}`, (signal) => kit.run(["open", file.fsPath, folder], { signal }));
    await show(folder);
  };

  /** A new theme, with its pages beside it. In a window without a folder it becomes the folder. */
  const show = async (folder: string) => {
    if (!workspace.getWorkspaceFolder(Uri.file(folder))) return void (await commands.executeCommand("vscode.openFolder", Uri.file(folder)));
    await themes.find();
    await window.showTextDocument(Uri.file(join(folder, "theme.json")));
    await previews.open(folder);
  };

  return Disposable.from(
    onTheme("openPreview", (theme) => previews.open(theme)),
    onTheme("chooseReport", chooseReport),
    onTheme("checkPages", (theme) => checks.allPages(theme)),
    onTheme("makePdf", make("pdf", "PDF")),
    onTheme("makeWord", make("docx", "Word")),
    onTheme("pack", pack),
    command("newTheme", newTheme),
    command("openThemeFile", openThemeFile),
  );
}

/** What goes wrong is said, and what somebody stopped isn't. */
const command = (name: string, work: (uri?: Uri) => Promise<unknown>): Disposable =>
  commands.registerCommand(`flawtrail.${name}`, async (uri?: unknown) => {
    try {
      await work(uri instanceof Uri ? uri : undefined);
    } catch (e) {
      if (!(e instanceof Stopped)) await say((e as Error).message);
    }
  });

const CHOOSE = "Choose a Browser";
/** The kit reads the browser from its surroundings. Here that is a setting. */
async function say(wrong: string): Promise<void> {
  const chosen = await window.showErrorMessage(wrong.replaceAll("CHROME_PATH", "the setting Chrome Path").replace(/^./, (c) => c.toUpperCase()), ...(wrong.includes("CHROME_PATH") ? [CHOOSE] : []));
  if (chosen === CHOOSE) await commands.executeCommand("workbench.action.openSettings", "flawtrail.chromePath");
}

const busy = <T>(title: string, work: (signal: AbortSignal) => Promise<T>): Thenable<T> =>
  window.withProgress({ location: ProgressLocation.Notification, title, cancellable: true }, (_, token) => {
    const stop = new AbortController();
    token.onCancellationRequested(() => stop.abort());
    return work(stop.signal);
  });

/** Beside the theme: in its folder it would become a part of it. */
const beside = (theme: string, name: string): Uri => Uri.file(join(dirname(theme), name));

/** A folder that isn't there yet, in the open folder or wherever somebody chooses. */
async function newFolder(name: string): Promise<string | undefined> {
  const open = workspace.workspaceFolders ?? [];
  const root = open.length > 1 ? await window.showWorkspaceFolderPick({ placeHolder: "In which folder?" }) : open[0];
  if (!root) {
    if (open.length) return undefined;
    const [parent] = (await window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: "Put It Here", title: `Where should the folder ${name} be?` })) ?? [];
    return parent && join(parent.fsPath, name);
  }
  const said = await window.showInputBox({
    title: "New folder",
    prompt: `Its folder in ${root.name}`,
    value: name,
    ignoreFocusOut: true,
    validateInput: async (typed) => {
      const path = join(root.uri.fsPath, typed.trim());
      if (!typed.trim() || isAbsolute(typed.trim()) || !inside(root.uri.fsPath, path)) return `Choose a folder in ${root.name}.`;
      return (await readdir(path).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? [] : [""]))).length ? "There is something there already. Choose another name." : undefined;
    },
  });
  return said && join(root.uri.fsPath, said.trim());
}

async function shippedThemes(folder: string): Promise<{ id: string; name: string; description: string }[]> {
  const ids = (await readdir(folder, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  return Promise.all(ids.map(async (id) => ({ ...(JSON.parse(await readFile(join(folder, id, "theme.json"), "utf8")) as { name: string; description: string }), id })));
}
