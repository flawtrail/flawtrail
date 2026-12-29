import { basename } from "node:path";
import { Disposable, EventEmitter, ThemeIcon, TreeItem, TreeItemCollapsibleState, Uri, window, workspace, type TreeDataProvider } from "vscode";
import type { Reports } from "./reports";
import { nameOf, type Themes } from "./watch";

/** What can be done with a theme, in the order somebody does it. */
const CHOICES = [
  { command: "openPreview", label: "Open Preview", icon: "open-preview" },
  { command: "chooseReport", label: "Report", icon: "book" },
  { command: "checkPages", label: "Check All Pages", icon: "checklist" },
  { command: "makePdf", label: "Make a PDF", icon: "file-pdf" },
  { command: "makeWord", label: "Make a Word File", icon: "file" },
  { command: "pack", label: "Pack for Flawtrail", icon: "package" },
] as const;

type Row = { theme: string; choice?: (typeof CHOICES)[number] };

/** The view in the bar at the side: every theme in the open folder, with all that can be done with it. Without one, package.json says how to begin. */
export function themesView(themes: Themes, reports: Reports): Disposable {
  const changed = new EventEmitter<void>();
  const rows: TreeDataProvider<Row> = {
    onDidChangeTreeData: changed.event,
    getChildren: (row) => (row ? CHOICES.map((choice) => ({ theme: row.theme, choice })) : themes.all.map((theme) => ({ theme }))),
    async getTreeItem({ theme, choice }) {
      if (!choice) {
        const item = new TreeItem((await nameOf(theme)) ?? basename(theme), TreeItemCollapsibleState.Expanded);
        item.id = theme;
        const folder = workspace.asRelativePath(theme);
        if (folder !== theme) item.description = folder;
        item.tooltip = theme;
        return item;
      }
      const item = new TreeItem(choice.label);
      item.id = `${theme}:${choice.command}`;
      item.iconPath = new ThemeIcon(choice.icon);
      item.command = { command: `flawtrail.${choice.command}`, title: choice.label, arguments: [Uri.file(theme)] };
      if (choice.command === "chooseReport") {
        const own = reports.of(theme);
        item.description = own ? basename(own) : "made-up";
        item.tooltip = "The report that this theme is shown with. Press to choose another.";
      }
      return item;
    },
  };
  const again = () => changed.fire();
  return Disposable.from(changed, window.registerTreeDataProvider("flawtrail.themes", rows), themes.onDidChange(again), reports.onDidChange(again));
}
