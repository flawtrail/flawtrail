# Themes as code

A report theme can carry its own templates, CSS and settings. People still
change the theme in the visual designer; the theme decides which sections and
fields they see there, such as Brand, Identity, Company name.

Open **Settings → Report themes → a theme → ⋯ → Edit as code** to turn the
built-in layout into templates you can change, or create a theme from the
**Assurance** preset to start from a finished example. **Fathom** shows how far
it goes: its cover is a sea chart that the templates draw from the findings. The
designer then has two views: **Settings** and **Code**. Code has a reference
panel for whatever file is open.

With an AI provider set up, **Design assistant** in the designer opens a panel beside
the pages, and writes or changes the code from a description. You see the pages
before you keep it.

Add files to the description to show what you mean:

- **A logo or photo** can be put in the theme.
- **A screenshot or a PDF of a document** is an example: the theme follows its
  colours, type and layout, not its texts. For a PDF, choose the pages that show
  the look best. Save Word and PowerPoint files as PDF first.

At most 8 pictures and pages go with one description. The browser turns them
into pictures and sends them to the AI provider with their exact main colours.
Flawtrail keeps only a picture that the proposal puts in the theme.

**Undo** (`Ctrl+Z`, or `Cmd+Z` on a Mac) takes back one change at a time,
wherever it was made: a setting, any of the files, a proposal you kept, a
version you copied to the draft. It goes back to when you opened the designer.

Templates use Vue's syntax but are parsed and interpreted, never executed.
There is no JavaScript, `v-html`, event handler or remote URL in a theme.

## Files

| File | What it does | Without it |
|---|---|---|
| `document.vue` | The pages, in order | Built-in cover, contents and body |
| `header.vue`, `footer.vue` | Every page except covers | The built-in header and footer |
| `background.vue` | Behind every page, covers included | Nothing |
| `finding.vue` | One finding, wherever it is printed | The built-in finding |
| any other name | A partial: `<theme-NAME :x="…" />`, which reads `props.x` | |
| `styles.css` | CSS for this theme's reports only | The standard document styles |
| `settings.json` | What the designer shows under Settings | |

## Pages

```html
<theme-cover />

<report-flow kind="toc">
  <theme-contents />
</report-flow>

<report-flow>
  <report-body />
</report-flow>

<report-page v-if="s.contactPage">
  <theme-contact />
</report-page>
```

- `<report-page>` is one page. With `kind="cover"` it has no page number,
  header or footer. It takes `class`, `style` and `data-…`. Content taller
  than the page is cut off.
- `<report-flow>` runs over as many pages as it needs, breaking between its
  direct children the way the report body does. Use `kind="toc"` for contents.
- `<report-body />` prints the report as written. `:section="sections[0].id"`
  prints one main section.
- `<report-rich :content="finding.description" />` prints formatted text.
- `<report-code language="http" :content="e.request" />` colours code. Put it in
  `<pre><code class="hljs">`. Leave `language` out and it takes the one the code looks like;
  `plaintext` leaves it as it is.
- Any element with `:data-for="entry.id"` receives the number of the page
  that heading ends up on.
- Report components (`<severity-summary />`, your own components) work too.

Everything else in `document.vue` has to be inside a page or a flow.

## Drawing

Templates can draw with SVG, from the same values as the text. This is a bar for
every finding, as long as its score:

```html
<svg viewBox="0 0 100 40" width="400" height="160" role="img" aria-label="Scores">
  <rect v-for="(f, i) in findings.slice(0, 8)" :y="i * 5" height="4"
    :width="f.cvss ? f.cvss.score * 10 : 1" :fill="'var(--d-sev-' + f.severity + ')'" />
</svg>
```

A template has no variables of its own. Loop over a list of one to keep a value:
`<template v-for="wide in [100 / findings.length]">`. Fathom's `chart.vue`,
`profile.vue` and `gauge.vue` are examples. Think of the report with no findings,
and of the one with two hundred: `slice` what has to fit on a page, and say so.

*Stripes*, *Monogram* and *Mosaic* draw everything from one colour, so they work for any
brand. Three helpers do that, in templates and in `styles.css`:

```html
<template v-for="ground in [mix(tokens.colors.primary, '#000000', 0.7)]">
  <rect width="100" height="40" :fill="ground" />
  <text x="4" y="30" :fill="readable(tokens.colors.primary, ground)">{{ letters(tokens.identity.companyName)[0] }}</text>
</template>
```

- `mix(hex, hex, amount)` is so much of the way from the first colour to the second, 0 to 1:
  `0.9` towards the paper is a light tint.
- `readable(hex, background)` is the colour as it is when text can be read in it on that
  background, and otherwise the nearest shade that can. Leave a third number out for text (4.5
  to 1), and use `3` for large shapes.
- `letters(text)` is a list of the letters as people count them. `é` is one, however it is
  written, and so is an emoji.

Give a drawing its colours and a `width` and `height` as attributes, not in `styles.css`: a Word
file gets the drawing as a picture, without the stylesheet. Give it `role="img"` and an
`aria-label` when it says something, and `role="presentation"` when it is only decoration.

## Values

`s` holds this theme's own settings and `tokens` the built-in ones
(`tokens.identity.companyName`, `tokens.colors.primary`). `cover`, `toc`,
`sections`, `findings`, `finding`, `page` and `watermark` describe the
document, next to `doc`, `report`, `fields` and the helpers that component
templates have. Themes also get `chrome(text)`, `fontStack(family)`,
`onColor(hex)`, `mix(hex, hex, amount)`, `readable(hex, background)`, `letters(text)`,
`cssUrl(image)` and `cssString(text)`.

A theme can [ask for more on each finding](THEMES.md#ask-for-more-on-each-finding), such as
the floor. The built-in layout prints that with the other facts. In a `finding.vue` of your
own, put a field where it belongs, by its key, or go through all of them:

```html
<p v-if="finding.fields.floor">Floor {{ finding.fields.floor }}</p>

<dl>
  <template v-for="x in finding.asked"><dt>{{ x.label }}</dt><dd>{{ x.text }}</dd></template>
</dl>
```

`finding.fields` has every value as text. `finding.asked` has only what is filled in, each with
its `key`, `label`, `text` and `value`, and a `url` if it is a link. The designer tells you
when the theme asks for something that `finding.vue` doesn't print.

## Settings

```json
{
  "groups": [
    {
      "section": "Brand",
      "title": "Identity",
      "icon": "stamp",
      "description": "Shown on covers and in headers and footers.",
      "fields": [
        { "token": "identity.companyName" },
        { "token": "identity.logo", "label": "Our logo" },
        { "key": "titleSize", "label": "Title size", "type": "number",
          "default": 46, "min": 24, "max": 72, "unit": "pt" }
      ]
    },
    { "builtin": "severity" }
  ]
}
```

- `"token"` shows a built-in value with its usual control.
- `"key"` declares a value of the theme's own, read as `s.titleSize`. Types:
  `color`, `font`, `number`, `boolean`, `text`, `textarea`, `select` (with
  `options`), `corner`, `sides`, `image`.
- `"builtin"` shows a whole built-in section: `brand`, `colors`, `type`,
  `page`, `cover`, `toc`, `chrome`, `tables`, `severity`, `components`,
  `watermark`, `labels`, `findings`. The last one, what the theme asks for on
  findings, is in the menu of every theme.
- Groups with the same `section` share one entry in the designer's menu.

## CSS

`styles.css` takes values and conditions:

```css
.cover h1 { font-size: {{ s.titleSize }}pt; color: {{ onColor(tokens.colors.primary) }}; }
{{#if s.compact}} .finding { gap: 2mm; } {{else}} .finding { gap: 5mm; } {{/if}}
{{#each ["high", "low"] as level}} .is-{{ level }} { color: var(--d-sev-{{ level }}); } {{/each}}
```

The theme's colours and fonts are also there as `var(--d-primary)`,
`var(--d-font-heading)` and so on.

## Drafts, publishing and mistakes

Code is part of the theme, so it is saved with the draft, published as a
version, pinned by delivered reports, and included in export and import. A
theme that is [shared with others](THEMES.md) takes the components from your
library that it uses along.

A draft can hold unfinished code; the preview shows the last version that
worked. Publishing runs every template over a sample report and over one
without findings, and is refused while anything fails. If a published theme
still fails on a real report, the PDF job fails with the template's name
instead of producing a broken report.

## In a Word file

A report downloaded as Word goes through the same templates. Headings, text, tables,
lists, pictures and the report's own components come along, in the colours and fonts
from the theme's settings. `styles.css` doesn't: Word can't read it, so text that it
hides is there in Word. Leave something out with `v-if` instead.

A drawing (`<svg>`) becomes a picture. Give it a `width` and `height` in pixels for its
size in Word, colours as attributes (`fill="var(--d-sev-high)"`), and an `aria-label`
that says what it shows. The stylesheet can still make it larger or smaller in the PDF.
The columns of a table are equally wide, unless each has a share:
`<colgroup><col style="width: 20%" /><col style="width: 80%" /></colgroup>`.

## What theme code can't do

An imported theme can come from anywhere, so its code is treated as hostile.

- **Run code.** Templates are parsed and interpreted. They read the values
  above and call the listed helpers and methods, nothing else.
- **Load from another site.** An image address or a `url(…)` could carry
  findings with it, so images, fonts and CSS load only from uploads
  (`/api/assets/…`) and `data:image/…`. Links may lead anywhere. The app's
  Content-Security-Policy and the PDF worker enforce the same limit.
- **Restyle the app.** `styles.css` applies inside this theme's documents only
  (`@scope`, which needs Chrome 118, Safari 17.4 or Firefox 146). `position: fixed`
  becomes `static`.
- **Hang the server or the browser.** Steps, nodes, text, nesting and time are
  limited. A check of all templates stops after 5 seconds.

`packages/renderer/test/security.test.ts` holds the attacks. Add to it when you
add a tag, a helper or a method.

## How the drawn themes work

Before you change Fathom, Perimeter or Flawtrail, or draw a theme of your own:

- **Drawings carry their colours and a size as attributes**, not in `styles.css`: a Word file gets
  them as pictures. The size is the one they have there.
- **Templates have no sine and no loop of their own making.** Curves and places are worked out
  beforehand and stand in the template as lists of numbers.
- A drawing has room for a certain number of findings. What doesn't fit is counted in words.

**Fathom** draws how serious something is as how deep it lies: on the cover from above, on the next
page from the side, and in the gauge of each finding. The chart is 1940 by 2230 tenths of a
millimetre and has 11 places per severity, kept clear of the names on the water. Its sea floor was
made by a script, `packages/core/scripts/fathom-chart.ts` in version 0.1.0-beta.11.

**Perimeter** draws a plan of 210 by 150 mm. Rooms are named by who belongs in them, and a finding is
an open door in the wall that its CVSS vector says it opens: `PR:N` the outer one, `PR:L` the next,
`PR:H` the inner one. Without vectors no walls are drawn as closed, because that would say nothing
was found. Doors on the way in stand on the left, all others are spread.

**Flawtrail** draws the logo as a trail with a dot for every finding, at most 60, larger the more
serious it is. Red, amber and green say how far a finding has come and nothing else. How serious it
is, is said in shades of purple and by size.

## In the source

- `packages/core/src/theme-code.ts`: package format, settings schema
- `packages/core/src/theme-packages.ts`: the standard layout
- `themes/`: the themes that come with Flawtrail, each in a folder with its templates and
  CSS as files. Good to learn from: Assurance is a layout of its own, Fathom, Perimeter
  and Flawtrail draw their pages from the findings, and Stripes, Monogram and Mosaic make everything from one colour. [How they get a new version](RELEASING.md#publish-a-new-version-of-a-report-theme)
- `packages/renderer/src/theme/`: engine, CSS templates, scope, check
- `apps/web/app/components/theme/`: the designer
