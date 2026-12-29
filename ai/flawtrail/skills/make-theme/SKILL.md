---
name: make-theme
description: Makes, changes and checks report themes for Flawtrail - the cover, colours, fonts, tables, header and footer of pentest reports, from plain values to templates and drawings of their own. Use when the user wants reports in Flawtrail to look like their company, wants a new report theme or a change to one, wants to share a theme with others, or works on a report theme file or a folder with a theme.json. For a Word template or a PDF to copy the look of, start with document-to-theme.
license: MIT
---

# Make a report theme for Flawtrail

A theme decides how reports look. It is a set of values, and where those aren't enough,
templates, components and CSS. You write it as a folder. It can't run code or reach anything.

## Which way

- **In a folder, with `flawtrail-theme`.** It shows the pages, finds mistakes and makes the PDF and
  the Word file on this computer. See if it is there: `flawtrail-theme --help`. If not, ask whether you
  may install it: `npm install -g @flawtrail/theme-kit`. It needs Node 22.18 or newer, and Chrome, Edge or
  Chromium. The rest of this skill is about that way.
- **In a Flawtrail you are connected to**, when it has the tools `list_themes` and `write_theme`. See
  [Work on a theme that is in Flawtrail](#work-on-a-theme-that-is-in-flawtrail).
- **With neither**, write the folder, and pack it with [theme-file.mjs](theme-file.mjs), which needs only
  Node. The files to read are then in the source, `https://github.com/flawtrail/flawtrail`:
  `docs/THEME-CODE.md`, `packages/core/src/theme.ts` for the values, and
  `packages/renderer/src/theme/reference.ts`. `pnpm theme:check <folder>` there says what is wrong.

Ask for what you can't know: the logo as SVG or a large PNG, and one for dark backgrounds, the exact
colours, the fonts and their licence, and a page that looks right to them.

Is it a small change to a theme they have? Then say where it is in the designer. That has undo,
versions and *View changes*, and what you give them as a file becomes a theme of its own.

## Make it

```sh
flawtrail-theme init my-theme --name "Kelpie Pay" --company "Kelpie Pay" --colour "#0a7d5c"
flawtrail-theme init my-theme --from stripes ...   # or from one that comes with Flawtrail
flawtrail-theme reference                          # what there is; then one topic at a time
flawtrail-theme check my-theme                     # after each change: file and line of what is wrong
```

Don't write from memory: `reference` says what this version has. Of the themes that come with it,
`corporate` is only values, `assurance` has a layout of its own, `stripes`, `monogram` and `mosaic` draw
everything from one colour, and `fathom`, `perimeter` and `flawtrail` draw from the findings.

```
my-theme/
  theme.json      id, name, version, description, publisher, license, values, assets
  assets/         logos, pictures and fonts, each listed in theme.json
  templates/      the layout: document.vue, cover.vue, footer.vue ...
  components/     severity-summary.vue draws that one your way; any other name is a new component
  styles.css      CSS for the report
  settings.json   what people can change in the designer
```

Start with values. They are often enough. The header, footer or finding stays the built-in one if you
leave its template out. To draw a built-in component another way, read
`flawtrail-theme reference severity-summary` first: `component` holds what that one worked out.

What people get wrong most:

- **A value whose name doesn't exist does nothing.** `check` lists those. A wrong value, such as a colour
  that isn't hex, is refused.
- **A font needs a file.** The built-in ones are in `packages/design/src/fonts.ts`. Any other goes
  in `assets/` and in `fonts.custom`. If you only name it, it looks right on a computer that
  has it, and wrong in the PDF.
- **Not every font may go into a theme.** Ask which licence allows it. Those that came with
  Windows, macOS or Office don't.
- **The two files aren't the same.** The one for your own Flawtrail keeps its name and logo. The
  one for others gets those of whoever adds it, so nobody's real ones should be in it.
- **Importing again can update.** Flawtrail asks whether the file is the new draft of the theme that is there or a
  theme of its own. Only with *Update* do engagements get the change, once it is published.
- **Without `settings.json` people can change almost nothing in the designer.** List at least
  the built-in sections: `{ "groups": [{ "builtin": "brand" }, { "builtin": "colors" }] }` and so on.
- **Words come from Flawtrail.** Write `t("contents")`, not "Contents": the next report may be in
  another language. Titles, customers, dates and people come from the report, never from a theme.
- **`styles.css` doesn't reach a Word file.** Pictures and drawings need their colours and size as
  attributes. What Word can't draw gets a file of its own: `templates/cover.docx.vue` stands in for
  `cover.vue` there, and the same goes for components. Or give the cover's `<report-page>` the class
  `sk-cover`: Word files then get the built-in cover, from the values.
- **Other reports are different:** no findings at all, two hundred of them, a title of three
  lines, no customer.
- **Text has to be readable.** Aim for a contrast of 4.5, and keep the five severities apart,
  also for somebody who is colour-blind.

## Prove that it works

```sh
flawtrail-theme check my-theme --visual
```

This lays out ten made-up reports, in English and Norwegian, with 0 to 200 findings, and says what is cut
off, hard to read, missing, empty or the wrong size in the Word file, with file and line. Put it right and
run it again. `--sample 0,5` makes it faster on the way.

**Then look at the pictures yourself**, all of them, before you say that you are done. They are in
`my-theme-pages`, with every page of each report. The check knows whether a text fits, not whether the page looks
good. Look at a page more closely with
`flawtrail-theme render my-theme --format png --pages 1-3`. Does something look odd? Change it, and look again.

Make the Word file too, with `--format docx`, and look at its cover, header and a table if you can open one. A
person can follow along while you work: `flawtrail-theme dev my-theme` shows the pages in a browser and follows every
change.

Do you have the tools `inspect_selection` and `explain_pagination`? Then `flawtrail-theme mcp` is connected. When
they say "this chart", ask `inspect_selection` what they have selected in the preview instead of asking them. Never guess why
something is on its page: `explain_pagination` has the reason and the numbers, and `compare_layout` says what your change did.

## Give it to them

```sh
flawtrail-theme pack my-theme            # my-theme.flawtrail-theme.json: their name and logo stay
flawtrail-theme pack my-theme --share    # the file for others
flawtrail-theme open file.json my-theme  # the other way, from what "Export file" gave
```

`theme-file.mjs` does the same: `node theme-file.mjs pack my-theme`.

They import the first file under **Settings → Report themes → Import**. If it says that it was imported as a
draft, a template is wrong. Have them give an engagement with made-up data the theme and look at its PDF.

To share a theme, they choose **Share this theme** in the designer. That takes out their name, logo and
texts, and says what is left to look at. A theme that should come with Flawtrail goes into
`themes/`, as in `docs/RELEASING.md`, and can't be taken away again.

## Work on a theme that is in Flawtrail

With the tools (the permission *Make and edit report themes*) there is nothing to import:

- `read_theme` gives the draft as files, with a `revision`. With `reference` it says how they are
  written, one topic at a time.
- `write_theme` takes only what changes, and that revision. Without a `themeId` it makes a new theme.
  Pictures and fonts go through `get_upload_address`, with `for: "theme"`.
- `check_theme` says what is wrong and saves nothing. `preview_theme` gives a picture of the pages: look at it with
  5 and with 50 findings.
- Did somebody else change the theme meanwhile? Read it again and put your change into that. Never write theirs
  away.

In a folder, `flawtrail theme pull "Kelpie Pay"` and `flawtrail theme push kelpie-pay` do the same with the command
`flawtrail`, 0.3 or newer.

You only write a draft. A person looks at it with **View changes** and presses **Publish**: say so, with the link
from the answer.

## At the end

Say where the files are, what you looked at and what you couldn't, and which fonts or
pictures stand in for others.
