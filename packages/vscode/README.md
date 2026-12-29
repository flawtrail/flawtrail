# Flawtrail Report Themes for VS Code

Make [report themes](../../docs/THEMES.md) for Flawtrail and see them on real pages beside the code. What is wrong
is on its line, and what a template can use is completed as you type.

![A theme's cover template, with the page it makes beside it](pictures/preview-dark.png)

Everything happens on your computer. The extension sends nothing, collects nothing and needs no Flawtrail. All it knows
comes from the [theme kit](../../docs/THEME-KIT.md) inside it, so there is nothing else to install.

## Get it

You need VS Code 1.104 or newer. Search for *Flawtrail* in the Extensions view, or run:

```sh
code --install-extension Flawtrail.flawtrail-themes
```

To make it from the source, run `pnpm install`, `pnpm --filter @flawtrail/theme-kit build` and
`pnpm --filter @flawtrail/vscode build` in a copy of [the repository](https://github.com/flawtrail/flawtrail).
The file is then in `packages/vscode/dist`: choose **Install from VSIX** in the menu of the Extensions view.

## The first theme

Press the Flawtrail icon in the bar at the side of VS Code. All you can do with a theme is there.

1. Choose **New Theme**, and start from a small one or from one that comes with Flawtrail. To change a theme you already
   have, export it from Flawtrail and choose **Open a Theme File** instead, or open its folder.
2. Choose **Open Preview**. Its pages come up beside the code. Change something and save: the page follows, and stays where you were.
3. When you are done, choose **Pack for Flawtrail**, and add the file in Flawtrail under **Settings → Report themes → Import**.

![The themes of the open folder at the side, with all that can be done with them](pictures/view-dark.png)

## What it does

- **Open Preview**, at the top right of a theme's files, shows a made-up report with 0, 5, 50 or 200 findings, all
  components, and the PDF and Word files.
- **Inspect**, at the top of the preview, says where something on a page comes from. Press a chart: its line is marked in the
  code, and **Flawtrail Inspector** below has its size on paper, the CSS rules and data it got, and why it is on that
  page, with the numbers. **Open source** goes to the line. Or put the cursor on a line of a template, and what it made is marked on
  the pages.
- **Report** shows the theme with a report of your own instead: a JSON file that you or an agent wrote. The preview, the PDF,
  the Word file and **Check All Pages** use it. `flawtrail-theme reference report` in the [theme kit](../../docs/THEME-KIT.md) says how to write one.
- **Problems** are at their file and line, each time you save.
- **Check All Pages** lays out ten reports and finds text that is cut off or hard to read, missing pictures, empty
  pages, dead links and more. It takes about half a minute. **Show Pages** then shows all of them: look at them too.
- **Completion**, and an explanation when you point at something: components and their properties, everything a
  report has, helpers, the names your own `v-for` makes, the values in `theme.json` and `settings.json`, and CSS.
- **Make a PDF** and **Make a Word File**.

![A chart selected in the preview, with its line marked in the code and its size and page break in the panel below](pictures/inspect-dark.png)

![A mistake in a template, underlined and in the list of problems](pictures/problem-dark.png)

![The fields of a finding, suggested in a template](pictures/completion-dark.png)

The commands are also in the menu that a theme's folder has in the Explorer, and in the list you get with F1. Several themes in
one folder work, at any depth. Folders whose name starts with a dot are left out.

## Good to know

- PDF, Word and **Check All Pages** need Chrome, Edge or Chromium. If yours is in an unusual place, set
  **Flawtrail: Chrome Path**. The preview needs none.
- An agent such as Claude Code or Codex can see what you have selected, so you can ask it to "make this smaller" without saying what
  *this* is. [How to connect it](../../docs/THEME-KIT.md#with-an-agent).
- After a click in the preview the keyboard belongs to that page. Click in the code before you press F1 again.
- A theme can't run code or load anything from elsewhere. Still, in a folder you haven't trusted nothing starts by itself:
  you choose the commands, and problems and completion wait.
- When a JSON file has a line `$schema` with an address at GitHub, VS Code gets the schema from there. Without the line, the
  extension uses the same one that it has with it, and nothing is loaded.
- To put a theme straight into Flawtrail, use [`flawtrail theme push`](../../docs/COMMAND-LINE.md#report-themes) in a terminal.

The licence is [AGPL-3.0](../../LICENSE).
