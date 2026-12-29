# Make a theme on your own computer

`flawtrail-theme` shows a [report theme](THEMES.md) on real pages while you write it, says what is
wrong with it, and makes the PDF and the Word file. It works without Flawtrail and without a
network, and an AI agent can use it too. What templates and CSS can do is in
[Themes as code](THEME-CODE.md).

## Get it

You need [Node.js](https://nodejs.org) 22.18 or newer, and Chrome, Edge or Chromium. If your browser is in
an unusual place, set `CHROME_PATH` to the program. The kit never downloads one.

```sh
npm install -g @flawtrail/theme-kit
```

Or without installing it: `npx @flawtrail/theme-kit init my-theme`. It is one package without dependencies.

To make it from the source, run `pnpm install` and `pnpm --filter @flawtrail/theme-kit build` in a copy of
[the repository](https://github.com/flawtrail/flawtrail). The file to install is then in `packages/theme-kit/dist`.

## The first theme

```sh
flawtrail-theme init my-theme      # asks for a name, your company and a colour
flawtrail-theme dev my-theme       # shows it on http://127.0.0.1:4460
```

`init --from stripes` starts from one of the themes that come with Flawtrail instead.

Open the folder in your editor beside the page. Each time you save, the page shows the change and
stays where you were. When something is wrong, it says in which file and on which line, and keeps the
last pages that worked.

- Choose a made-up report with 0, 5, 50 or 200 findings, in English or Norwegian, as a draft, final
  or after a retest.
- **All pages** shows the whole report at a glance.
- **Components** has every built-in component and those of the theme, with their properties to try.
  Where the theme draws a built-in one its own way, you see both.
- **PDF** and **Word** make the files, with the same code as Flawtrail.

Only your own computer can open the page. A theme can't run code or load anything from elsewhere.

## In VS Code

[Flawtrail Report Themes](https://marketplace.visualstudio.com/items?itemName=Flawtrail.flawtrail-themes) is an extension with the kit inside it. It shows the pages beside the code, marks what is wrong on its line, and
completes components, their properties and everything a report has. Press the Flawtrail icon in the bar at the side to see all
of it. New themes, the PDF, the Word file, `check --visual`
and the file for Flawtrail are commands, and nobody has to install the kit or Node.js for it.

Search for *Flawtrail* in the Extensions view. [What it does](../packages/vscode/README.md).

## Before you call it done

```sh
flawtrail-theme check my-theme --visual
```

This lays out 10 reports and looks for what is easy to miss: text that is cut off, runs off the page or
is hard to read, missing fonts and pictures, empty pages, a heading alone at the bottom of a page,
dead links, wrong page numbers, and pictures with the wrong size in the Word file. Each one comes with its
page, file and line, and what to do about it. What it can't be sure of is in a list of its own.

It also writes pictures with every page, in `my-theme-pages`. **Look at them.** A program sees that a
text fits, not that the page looks good. `--sample 0,5` and `--lang en` make it faster while you work.

## Into Flawtrail

```sh
flawtrail-theme pack my-theme            # my-theme.flawtrail-theme.json
flawtrail-theme pack my-theme --share    # for others: my-theme-1.0.0.report-theme.json
flawtrail-theme open some.flawtrail-theme.json my-copy
```

Add the first file under **Settings → Report themes → Import**. Your company's name and logo are in it. Import it
again after a change and choose **Update**: it becomes the draft of the theme that is there. The second is for [the public list](THEMES.md#share-a-theme): use a made-up company, and only fonts and pictures that
others may have. `open` makes a folder again of a theme that you exported.

With an API key that may edit themes, [`flawtrail theme push`](COMMAND-LINE.md) puts the folder into Flawtrail
as a draft.

## The files alone

```sh
flawtrail-theme render my-theme --format pdf --sample 50 --lang nb --out report.pdf
flawtrail-theme render my-theme --format docx
flawtrail-theme render my-theme --format png --pages 1-3
```

`dev`, `check --visual` and `render` take `--report my.json`, a report of your own.
`flawtrail-theme reference report` prints an example to start from. Use made-up data: what is in it
ends up in pictures and files.

## What a theme can use

```sh
flawtrail-theme reference                      # the topics
flawtrail-theme reference values               # every value in theme.json
flawtrail-theme reference severity-summary     # one component, and what your own version of it can read
```

`init` puts a `$schema` line in the JSON files, so an editor such as VS Code completes them and marks
mistakes. It isn't part of the theme. Without our extension, VS Code says that the address is untrusted
until you allow it: hold the pointer over the line and choose **Configure Trusted Domains**. With the extension it just works,
and `init --no-schema` leaves the line out.

## In a pipeline

Every command takes `--json`. The exit code is 0 when all is well, 1 when something is wrong with the
theme, and 2 when the command was used wrongly or can't work on that computer, for example because there is no
browser.
