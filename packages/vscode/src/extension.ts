import { workspace, type ExtensionContext } from "vscode";
import { Checks } from "./checks";
import { registerCommands } from "./commands";
import { Inspector } from "./inspector";
import { jsonSupport } from "./json";
import { Kit } from "./kit";
import { templateSupport } from "./language";
import { Previews } from "./preview";
import { Reports } from "./reports";
import { themesView } from "./view";
import { Themes } from "./watch";

let kit: Kit | undefined;

export async function activate(context: ExtensionContext): Promise<void> {
  const at = (path: string) => context.asAbsolutePath(path);
  kit = new Kit(at("start-kit.mjs"), at("kit/cli.js"), (): Record<string, string> => {
    const chrome = workspace.getConfiguration("flawtrail").get<string>("chromePath")?.trim();
    return chrome ? { CHROME_PATH: chrome } : {};
  });
  const themes = new Themes();
  const reports = new Reports(context.workspaceState);
  const checks = new Checks(kit, themes, reports, context);
  const inspector = new Inspector(themes, context.extensionUri);
  const previews = new Previews(kit, reports, inspector, context.extensionUri);
  context.subscriptions.push(themes, reports, checks, inspector, themesView(themes, reports), reports.onDidChange((theme) => previews.again(theme)), templateSupport(kit, themes), jsonSupport(at("kit/schemas"), themes), registerCommands({ kit, themes, reports, previews, checks, shipped: at("kit/themes") }));
  await themes.find();
}

/** VS Code waits for this, so nothing is left running. */
export const deactivate = (): Promise<void> | undefined => kit?.dispose();
