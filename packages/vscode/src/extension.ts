import { workspace, type ExtensionContext } from "vscode";
import { Checks } from "./checks";
import { registerCommands } from "./commands";
import { jsonSupport } from "./json";
import { Kit } from "./kit";
import { templateSupport } from "./language";
import { Previews } from "./preview";
import { Themes } from "./watch";

let kit: Kit | undefined;

export async function activate(context: ExtensionContext): Promise<void> {
  const at = (path: string) => context.asAbsolutePath(path);
  kit = new Kit(at("start-kit.mjs"), at("kit/cli.js"), (): Record<string, string> => {
    const chrome = workspace.getConfiguration("flawtrail").get<string>("chromePath")?.trim();
    return chrome ? { CHROME_PATH: chrome } : {};
  });
  const themes = new Themes();
  const checks = new Checks(kit, themes, context);
  const previews = new Previews(kit, context.extensionUri);
  context.subscriptions.push(themes, checks, templateSupport(kit, themes), jsonSupport(at("kit/schemas"), themes), registerCommands({ kit, themes, previews, checks, shipped: at("kit/themes") }));
  await themes.find();
}

/** VS Code waits for this, so nothing is left running. */
export const deactivate = (): Promise<void> | undefined => kit?.dispose();
