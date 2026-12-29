import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, type ElectronApplication, type Frame, type Locator, type Page } from "playwright-core";

// The VS Code that is installed, with a profile of its own in an empty folder and the
// finished .vsix as its only extension. It never sees anybody's settings or extensions, and
// nothing of it is left afterwards.

const CODE = process.env.VSCODE_PATH ?? { win32: "C:/Program Files/Microsoft VS Code/Code.exe", darwin: "/Applications/Visual Studio Code.app/Contents/MacOS/Electron", linux: "/usr/share/code/code" }[process.platform as string]!;
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const { version } = JSON.parse(readFileSync(here("../../package.json"), "utf8")) as { version: string };
const VSIX = here(`../../dist/flawtrail-themes-${version}.vsix`);
export const shipped = (id: string): string => here(`../../dist/extension/kit/themes/${id}`);
export const mossgate = here("../../../theme-kit/test/mossgate");

const QUIET = {
  "telemetry.telemetryLevel": "off",
  "update.mode": "none",
  "extensions.autoUpdate": false,
  "extensions.autoCheckUpdates": false,
  "extensions.ignoreRecommendations": true,
  "workbench.enableExperiments": false,
  "workbench.startupEditor": "none",
  "workbench.tips.enabled": false,
  "workbench.secondarySideBar.defaultVisibility": "hidden",
  "chat.disableAIFeatures": true,
  "git.enabled": false,
  "window.restoreWindows": "none",
  "window.dialogStyle": "custom",
  "files.simpleDialog.enable": true,
  "editor.minimap.enabled": false,
  "editor.wordBasedSuggestions": "off",
  "security.workspace.trust.startupPrompt": "never",
};

export interface Options {
  settings?: Record<string, unknown>;
  trusted?: boolean;
  size?: { width: number; height: number };
}

export class Code {
  readonly app: ElectronApplication;
  readonly page: Page;
  readonly profile: string;
  constructor(app: ElectronApplication, page: Page, profile: string) {
    this.app = app;
    this.page = page;
    this.profile = profile;
  }

  static async open(folder: string | undefined, { settings, trusted = true, size = { width: 1400, height: 900 } }: Options = {}): Promise<Code> {
    const profile = mkdtempSync(join(process.env.VSCODE_TEST_DIR ?? tmpdir(), "flawtrail-code-"));
    const [data, extensions] = [join(profile, "data"), join(profile, "extensions")];
    mkdirSync(join(data, "User"), { recursive: true });
    writeFileSync(join(data, "User/settings.json"), JSON.stringify({ ...QUIET, ...settings }));
    const apart = [`--user-data-dir=${data}`, `--extensions-dir=${extensions}`];
    // What a terminal in VS Code says to programs in it would lead to that window.
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && !/^(?:VSCODE_(?!PATH)|ELECTRON_|NODE_OPTIONS|CHROME_)/.test(k))) as Record<string, string>;
    const bin = process.platform === "win32" ? join(dirname(CODE), "bin/code.cmd") : process.platform === "darwin" ? join(dirname(CODE), "../Resources/app/bin/code") : join(dirname(CODE), "bin/code");
    // A .cmd needs a shell on Windows.
    execFileSync(`"${bin}"`, [...apart, "--install-extension", VSIX].map((a) => `"${a}"`), { env: clean, shell: true });
    const app = await _electron.launch({
      executablePath: CODE,
      args: [...apart, ...(trusted ? ["--disable-workspace-trust"] : []), "--skip-welcome", "--skip-release-notes", "--disable-updates", "--disable-crash-reporter", "--new-window", ...(folder ? [folder] : [])],
      env: clean,
      timeout: 60_000,
    });
    const page = await app.firstWindow();
    await page.locator(".monaco-workbench").waitFor({ timeout: 60_000 });
    // While VS Code starts, an answer can get lost ("garbage collected"), so this waits for the window.
    await app.evaluate(({ BrowserWindow, session }, { size, to }) => {
      BrowserWindow.getAllWindows()[0]!.setContentSize(size.width, size.height);
      // Without this a download asks with a dialog of the system, on somebody's screen.
      session.defaultSession.on("will-download", (_: unknown, item: { setSavePath(path: string): void; getFilename(): string }) => item.setSavePath(`${to}/${item.getFilename()}`));
    }, { size, to: profile });
    return new Code(app, page, profile);
  }

  /** Changes a setting while it runs. */
  set(settings: Record<string, unknown>): void {
    const file = join(this.profile, "data/User/settings.json");
    writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as object), ...settings }));
  }

  /** As when the computer ends it: nothing gets to clean up. What was started here only started VS Code. */
  async kill(): Promise<void> {
    process.kill(await this.app.evaluate(() => process.pid), "SIGKILL");
  }

  async close(): Promise<void> {
    await this.app.close().catch(() => undefined);
    rmSync(this.profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }

  /** As a person presses it: 100 ms. */
  async press(what: Locator): Promise<void> {
    await what.click({ delay: 100 });
  }

  /** Presses something on the pages of a preview, in its corner. Playwright would press beside it, since the pages have a zoom. */
  async pressOnPage(frame: Frame, selector: string, nth = 0): Promise<void> {
    const at = await frame.locator(`.sk-paged ${selector}`).nth(nth).evaluate((el) => {
      el.scrollIntoView({ block: "center" });
      const { left, top } = el.getBoundingClientRect();
      // VS Code has the older kind of zoom switched on, in which an element counts in its own pixels.
      let zoom = 1;
      if (!("currentCSSZoom" in el)) for (let at = el; at; at = at.parentElement) zoom *= Number(at.ownerDocument.defaultView.getComputedStyle(at).zoom);
      return { left: left * zoom, top: top * zoom };
    });
    const box = (await (await frame.frameElement()).boundingBox())!;
    await this.page.mouse.move(box.x + at.left + 2, box.y + at.top + 2);
    await this.page.mouse.click(box.x + at.left + 2, box.y + at.top + 2, { delay: 100 });
  }

  /** The inspector in the panel below the code. */
  async inspector(): Promise<Frame | undefined> {
    for (const f of this.page.frames()) if (!f.url().startsWith("http") && (await f.locator("#app > main").count().catch(() => 0))) return f;
    return undefined;
  }

  /** Chooses from the list at the top of the window. Right after the start it isn't complete. */
  async #choose(key: string, text: string, label: string, folder = ""): Promise<void> {
    const row = this.page.locator(".quick-input-list .monaco-list-row", { hasText: label }).filter({ hasText: folder }).first();
    for (let tries = 5; ; tries--) {
      await this.page.keyboard.press(key);
      const box = this.page.locator(".quick-input-widget input.input");
      await box.waitFor();
      await box.fill(text);
      if (await row.waitFor({ timeout: 4000 }).then(() => true, () => tries === 1)) return this.press(row);
      await this.page.keyboard.press("Escape");
    }
  }

  async openFile(path: string): Promise<void> {
    const [name = "", folder] = path.split("/").reverse();
    // The list has files with the same name in other folders until it is filtered.
    await this.#choose("Control+P", path, name, folder);
    await this.page.locator(`.tab.active[data-resource-name="${name}"]`).waitFor();
  }

  /** From the command palette, by its name. */
  run(command: string): Promise<void> {
    return this.#choose("F1", `>${command}`, command);
  }

  /** What is suggested where the cursor is. */
  async suggestions(): Promise<string[]> {
    await this.page.keyboard.press("Control+Space");
    const rows = this.page.locator(".suggest-widget.visible .monaco-list-row");
    await rows.first().waitFor({ timeout: 15_000 }).catch(() => undefined);
    const found = await rows.locator(".label-name").allTextContents();
    await this.page.keyboard.press("Escape");
    return found;
  }

  /** What is said in a corner. */
  notice(text: string | RegExp): Locator {
    return this.page.locator(".notification-toast", { hasText: text });
  }

  /** Answers a question at the top of the window. */
  async answer(text: string): Promise<void> {
    const box = this.page.locator(".quick-input-widget input.input");
    await box.waitFor();
    await box.fill(text);
    await this.page.waitForTimeout(300);
    await this.page.keyboard.press("Enter");
  }

  /** The commands of the extension that the palette has now. */
  async commands(): Promise<string[]> {
    await this.page.keyboard.press("F1");
    const box = this.page.locator(".quick-input-widget input.input");
    await box.waitFor();
    await box.fill(">Flawtrail: ");
    await this.page.waitForTimeout(600);
    const names = await this.page.locator(".quick-input-list .monaco-list-row .label-name").allTextContents();
    await this.page.keyboard.press("Escape");
    return names.filter((n) => n.startsWith("Flawtrail:"));
  }

  /** What the panel Problems says, line by line. */
  async problems(): Promise<string[]> {
    if (!(await this.page.locator(".markers-panel").isVisible())) await this.page.keyboard.press("Control+Shift+M");
    await this.page.locator(".markers-panel").waitFor();
    await this.page.waitForTimeout(500);
    return (await this.page.locator(".markers-panel .monaco-list-row").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  }

  /** The kit's page in each preview that is open. */
  previews(): Frame[] {
    return this.page.frames().filter((f) => /^http:\/\/127\.0\.0\.1:\d+\//.test(f.url()));
  }
}

/** A folder with these themes in it, by the name of the folder they get. */
export function workspace(name: string, themes: Record<string, string>): string {
  const folder = join(mkdtempSync(join(process.env.VSCODE_TEST_DIR ?? tmpdir(), "flawtrail-work-")), name);
  mkdirSync(folder, { recursive: true });
  for (const [to, from] of Object.entries(themes)) cpSync(from, join(folder, to), { recursive: true });
  return folder;
}

/** The kits that run for a folder of workspace(). */
export function kits(folder: string): string[] {
  // The part that isn't lost when a system writes it with another alphabet.
  const part = basename(dirname(folder));
  if (process.platform !== "win32") return execFileSync("ps", ["-eo", "pid,args"], { encoding: "utf8" }).split("\n").filter((l) => l.includes("start-kit.mjs") && l.includes(part));
  const out = execFileSync("powershell.exe", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"CommandLine LIKE '%start-kit.mjs%'\" | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }"], { encoding: "utf8" });
  return out.split(/\r?\n/).filter((l) => l.includes(part) && !l.includes("Get-CimInstance"));
}
