---
name: make-theme
description: Makes, changes and checks report themes for Flawtrail - the cover, colours, fonts, tables, header and footer of pentest reports, from plain values to templates and drawings of their own. Use when the user wants reports in Flawtrail to look like their company, wants a new report theme or a change to one, wants to share a theme with others, or works on a report theme file or a folder with a theme.json. For a Word template or a PDF to copy the look of, start with document-to-theme.
license: MIT
---

# Make a report theme for Flawtrail

A theme decides how reports look. It is a set of values, and where those aren't enough,
templates and CSS. You write it as a folder and pack that into one file, which a person brings
in under **Settings → Report themes → Import**. It can't run code or reach anything.

## Before you write

1. Find the Flawtrail source, to read and to check with. If you aren't in a copy, ask where
   one is, or whether you may clone `https://github.com/flawtrail/flawtrail`, and run
   `pnpm install` there. A company's own theme doesn't go into it: make its folder elsewhere.
2. Read these there. They change with the version, so don't write from memory.
   - `packages/core/src/theme.ts` has every value, its limits, and what it is if you leave it out.
   - `docs/THEME-CODE.md` is about templates, CSS and settings, and
     `packages/renderer/src/theme/reference.ts` lists what templates can use.
   - `docs/THEMES.md` is about adding, sharing and new versions.
3. Look at the theme in `themes/` that is most like what you want: `corporate` is only values,
   `assurance` has a layout of its own, `stripes`, `monogram` and `mosaic` draw everything from
   one colour, `fathom`, `perimeter` and `flawtrail` draw from the findings.
4. Ask for what you can't know: the logo as SVG or a large PNG, and one for dark backgrounds,
   the exact colours, the fonts and their licence, and a page that looks right to them.

Is it a small change to a theme they have? Then say where it is in the designer. That has undo,
versions and *See what changes*, and what you give them as a file becomes a theme of its own.

## Make it

```
my-theme/
  theme.json      id, name, version, description, publisher, license, values, assets
  assets/         logos, pictures and fonts, each listed in theme.json
  templates/      where values aren't enough: document.vue, cover.vue …
  styles.css      only with templates
  settings.json   only with templates
```

Start with values. If they aren't enough, take the standard layout and change that:
`STANDARD_THEME_CODE` in `packages/core/src/theme-packages.ts`. `document.vue` is always there.
The header, footer or finding stays the built-in one if you leave its template out. The classes
of the built-in parts are in `packages/renderer/src/styles/document.css`.

The script [theme-file.mjs](theme-file.mjs) needs only Node:

```sh
node theme-file.mjs pack my-theme            # my-theme.flawtrail-theme.json, to import
node theme-file.mjs pack my-theme --share    # the file for others, which can be checked
node theme-file.mjs open file.json my-theme  # the other way, from what "Export file" gave
```

What people get wrong most:

- **A value whose name doesn't exist is left out without a word.** Compare each name with
  `theme.ts`. One that is wrong, such as a colour that isn't hex, is refused.
- **A font needs a file.** The built-in ones are in `packages/design/src/fonts.ts`. Any other goes
  in `assets/` and in `fonts.custom`. If you only name it, it looks right on a computer that
  has it, and wrong in the PDF.
- **Not every font may go into a theme.** Ask which licence allows it. Those that came with
  Windows, macOS or Office don't.
- **The two files aren't the same.** The one for your own Flawtrail keeps its name and logo. The
  one for others gets those of whoever adds it, so nobody's real ones should be in it.
- **Each import makes a new theme.** Engagements stay on the one they have.
- **Without `settings.json` people can change almost nothing in the designer.** List at least
  the built-in sections: `{ "groups": [{ "builtin": "brand" }, { "builtin": "colors" }] }` and so on.
- **Words come from Flawtrail.** Write `t("contents")`, not "Contents": the next report may be in
  another language. Titles, customers, dates and people come from the report, never from a theme.
- **`styles.css` doesn't reach a Word file.** Drawings need their colours and size as attributes.
  A cover of your own is plain there, and a white logo can't be seen. Give its `<report-page>`
  the class `sk-cover` as well: Word files then get the built-in cover, from the values.
- **Other reports are different:** no findings at all, two hundred of them, a title of three
  lines, no customer.
- **Text has to be readable.** Aim for a contrast of 4.5, and keep the five severities apart,
  also for somebody who is colour-blind.

## Prove that it works

- Pack it with `--share`, and run `pnpm theme:check` in the source with the full path of that
  file, also for a theme you won't share. It runs every template over a sample report and over
  one without findings, and says what fails.
- Have the user import the other file. If it says that it was imported as a draft, a template
  is wrong. The designer shows a sample report: look at every page with them.
- Have them give an engagement with made-up data the theme, and make its PDF and Word file. Look
  at those yourself: the cover, the contents, a table, a finding and the last page. Only there you
  see that a font is missing.

To share it, they choose **Share this theme** in the designer. That takes out their name, logo and
texts, and says what is left to look at. A theme that should come with Flawtrail goes into
`themes/`, as in `docs/RELEASING.md`, and can't be taken away again.

Say at the end where the files are, what you looked at and what you couldn't, and which fonts or
pictures stand in for others.
