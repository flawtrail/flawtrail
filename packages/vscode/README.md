# Flawtrail Report Themes for VS Code

Make [report themes](../../docs/THEMES.md) for Flawtrail and see them on real pages beside the code. What is wrong
is on its line, and what a template can use is completed as you type.

![A theme's cover template, with the page it makes beside it](pictures/preview-dark.png)

Everything happens on your computer. The extension sends nothing, collects nothing and needs no Flawtrail. All it knows
comes from the [theme kit](../../docs/THEME-KIT.md) inside it, so there is nothing else to install.

## Get it

You need VS Code 1.104 or newer. It isn't on the Marketplace yet. Make it from the source, with
[Node.js](https://nodejs.org) 22.18 or newer:

```sh
git clone https://github.com/flawtrail/flawtrail && cd flawtrail
corepack enable && pnpm install
pnpm --filter @flawtrail/theme-kit build
pnpm --filter @flawtrail/vscode build
code --install-extension packages/vscode/dist/flawtrail-themes-0.1.0.vsix
```

That last file is all there is to it. Somebody you give it to chooses **Install from VSIX** in the menu of the
Extensions view.

## The first theme

1. Open a folder, press F1 and choose **Flawtrail: New Theme**. Start from a small theme or from one that comes with Flawtrail.
2. Its pages open beside it. Change something and save: the page follows, and stays where you were.
3. When you are done, choose **Flawtrail: Pack for Flawtrail**, and add the file in Flawtrail under **Settings → Report
   themes → Import**.

To change a theme you already have, export it from Flawtrail and choose **Flawtrail: Open a Theme File as a Folder**.

## What it does

- **Open Preview**, at the top right of a theme's files, shows a made-up report with 0, 5, 50 or 200 findings, all
  components, and the PDF and Word files.
- **Problems** are at their file and line, each time you save.
- **Check All Pages** lays out ten reports and finds text that is cut off or hard to read, missing pictures, empty
  pages, dead links and more. It takes about half a minute. **Show Pages** then shows all of them: look at them too.
- **Completion**, and an explanation when you point at something: components and their properties, everything a
  report has, helpers, the names your own `v-for` makes, the values in `theme.json` and `settings.json`, and CSS.
- **Make a PDF** and **Make a Word File**.

![A mistake in a template, underlined and in the list of problems](pictures/problem-dark.png)

![The fields of a finding, suggested in a template](pictures/completion-dark.png)

The commands are also in the menu that a theme's folder has in the Explorer. Several themes in one folder work, at any depth.

## Good to know

- PDF, Word and **Check All Pages** need Chrome, Edge or Chromium. If yours is in an unusual place, set
  **Flawtrail: Chrome Path**. The preview needs none.
- After a click in the preview the keyboard belongs to that page. Click in the code before you press F1 again.
- A theme can't run code or load anything from elsewhere. Still, in a folder you haven't trusted nothing starts by itself:
  you choose the commands, and problems and completion wait.
- If VS Code asks whether it may load a schema from GitHub, you don't need it: the extension has the same one. Take the
  line `$schema` out, and the question goes away.
- To put a theme straight into Flawtrail, use [`flawtrail theme push`](../../docs/COMMAND-LINE.md#report-themes) in a terminal.

The licence is [AGPL-3.0](../../LICENSE).
