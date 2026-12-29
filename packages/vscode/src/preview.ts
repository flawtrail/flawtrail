import { randomBytes } from "node:crypto";
import { basename } from "node:path";
import { env, Uri, ViewColumn, window, type WebviewPanel } from "vscode";
import type { Inspector } from "./inspector";
import { Stopped, type Kit } from "./kit";
import { previewPage, waitingPage } from "./pages";
import type { Reports } from "./reports";
import { nameOf } from "./watch";

/** The theme on real pages beside its code, as the kit shows it. One panel for each theme. */
export class Previews {
  readonly #open = new Map<string, WebviewPanel>();
  readonly #kit: Kit;
  readonly #reports: Reports;
  readonly #inspector: Inspector;
  readonly #icon: { light: Uri; dark: Uri };

  constructor(kit: Kit, reports: Reports, inspector: Inspector, extension: Uri) {
    this.#kit = kit;
    this.#reports = reports;
    this.#inspector = inspector;
    this.#icon = { light: Uri.joinPath(extension, "mark-light.svg"), dark: Uri.joinPath(extension, "mark-dark.svg") };
  }

  /** Once more from the start, if it is open: with another report. */
  async again(theme: string): Promise<void> {
    const there = this.#open.get(theme);
    if (!there) return;
    there.dispose();
    await this.open(theme);
  }

  async open(theme: string): Promise<void> {
    const there = this.#open.get(theme);
    if (there) return there.reveal(undefined, true);
    const name = basename(theme);
    const panel = window.createWebviewPanel("flawtrail.preview", `Preview: ${name}`, { viewColumn: ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] });
    this.#open.set(theme, panel);
    panel.iconPath = this.#icon;
    panel.webview.html = waitingPage(name);
    const closed = new AbortController();
    const inspected = this.#inspector.join(theme, name, (r) => void panel.webview.postMessage(r));
    panel.webview.onDidReceiveMessage((m) => inspected.heard(m));
    panel.onDidDispose(() => {
      this.#open.delete(theme);
      inspected.leave();
      closed.abort();
    });
    void nameOf(theme).then((title) => title && !closed.signal.aborted && (panel.title = `Preview: ${title}`));

    let why: string | undefined;
    try {
      const running = await this.#kit.dev(theme, closed.signal, this.#reports.args(theme));
      closed.signal.addEventListener("abort", () => void running.stop());
      if (closed.signal.aborted) return void (await running.stop());
      // Elsewhere when VS Code works on another computer.
      const url = await env.asExternalUri(Uri.parse(running.url));
      if (!closed.signal.aborted) panel.webview.html = previewPage(name, url.toString(true), randomBytes(16).toString("hex"));
      why = await running.ended;
    } catch (e) {
      if (!(e instanceof Stopped)) why = (e as Error).message;
    }
    if (closed.signal.aborted) return;
    panel.dispose();
    if ((await window.showErrorMessage(`The preview of ${name} has stopped. ${why ?? ""}`.trim(), START_AGAIN)) === START_AGAIN) await this.open(theme);
  }
}

const START_AGAIN = "Start Again";
