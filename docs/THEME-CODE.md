# Themes as code

A report theme can carry its own templates, CSS and settings. People still
change the theme in the visual designer; the theme decides which sections and
fields they see there, such as Brand, Identity, Company name.

Open **Settings → Report themes → a theme → ⋯ → Edit as code** to turn the
built-in layout into templates you can change, or create a theme from the
**Assurance** preset to start from a finished example. **Fathom** shows how far
it goes: its cover is a sea chart that the templates draw from the findings. The
designer then has **Code** beside **Settings** and **Components**: the same files as
the theme's folder, with a reference panel for whatever file is open.

You don't need any of that to change how one component looks. **Components** is there in
every theme. Choose **Add → Replace a built-in one**, and it starts with a template
that shows what the built-in one says, with a preview beside it that you can compare with
the built-in one. **New component** makes one that only this theme has.

With an AI provider set up, **Design assistant** in the designer opens a panel beside
the pages, and writes or changes the code from a description: layout, components and
templates for Word. You see the pages and which files it wants to change, and can open each
of them, before you keep it.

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
| `components/NAME.vue` | A [component](#components): a built-in one drawn your way, or one of your own | |
| `styles.css` | CSS for this theme's reports only | The standard document styles |
| `settings.json` | What the designer shows under Settings | |

Any template can have a second one for Word, such as `cover.docx.vue`
([more](#in-a-word-file)).

As a folder on your computer, templates are in `templates/`, and fonts and pictures in `assets/`.
[Make a theme on your own computer](THEME-KIT.md) shows such a folder while you write it.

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
  than the page is cut off. When a report starts with a cover and a word in
  its first `<h1>` is wider than the line, the whole title gets smaller, down
  to 12 pt, until the word fits. A word with a hyphen or `&shy;` breaks there
  instead, and a title that fits stays as you made it.
- `<report-flow>` runs over as many pages as it needs, breaking between its
  direct children the way the report body does. Use `kind="toc"` for contents.
- `<report-body />` prints the report as written. `:section="sections[0].id"`
  prints one main section, and `role="executive-summary"` the ones
  [of that type](#sections-by-what-they-are-for).
- `<report-rich :content="finding.description" />` prints formatted text.
- `<report-code language="http" :content="e.request" />` colours code. Put it in
  `<pre><code class="hljs">`. Leave `language` out and it takes the one the code looks like;
  `plaintext` leaves it as it is.
- Any element with `:data-for="entry.id"` receives the number of the page
  that heading ends up on.
- Report components (`<severity-summary />`, your own components) work too.

Everything else in `document.vue` has to be inside a page or a flow.

### Sections by what they are for

People call the summary of a report *Executive summary*, *In short* or *Sammendrag*. Whatever it is
called, `role` is what somebody chose under **Section type**: `executive-summary`, `introduction`,
`scope`, `method`, `findings`, `recommendations`, `conclusion`, `appendix`, or empty. This gives the
summary a page of its own, and prints the rest after it:

```html
<report-page v-if="sections.some(x => x.role === 'executive-summary')">
  <div class="sk-page-body">
    <report-body role="executive-summary" />
  </div>
</report-page>

<report-flow>
  <template v-for="x in sections">
    <report-body v-if="x.role !== 'executive-summary'" :section="x.id" />
  </template>
</report-flow>
```

`sk-page-body` keeps the margins of the theme. What is too long for a `<report-page>` is cut off,
so use a `<report-flow>` for a section that can be long.

## Components

### Draw a built-in one your way

A file with the name of a [built-in component](#the-names-of-the-built-in-ones) decides how that one
looks in reports with this theme. Testers use it as before, with the same properties. This is
`components/severity-summary.vue` as a ring:

```html
<!-- components/severity-summary.vue -->
<div class="ring">
  <svg viewBox="0 0 100 100" width="170" height="170" role="img" :aria-label="component.summary">
    <path v-if="!component.total" :d="arc(50, 50, 48, 0, 1, 31)" :fill="theme.border" />
    <path v-for="x in component.figures" :d="arc(50, 50, 48, x.from, x.to, 31)" :fill="x.color" />
    <text x="50" y="57" text-anchor="middle" font-size="20" :fill="theme.heading">{{ component.total }}</text>
  </svg>
  <ul>
    <li v-for="x in component.figures.filter(x => x.count)">{{ x.count }} {{ x.label }}</li>
  </ul>
</div>

<style>
.ring { display: flex; align-items: center; gap: 10mm; }
</style>
```

- `component` has what the built-in one works out, already chosen from by its properties: with
  *Count: Open findings* the ring has only those. `component.values` has the properties themselves.
- In a list whose items have a `share`, they also have `from` and `to`: where each one begins and
  ends when they follow each other, from 0 to 1.
- `<severity-summary />` in this file is still the built-in one. Put something around it that way.
- The `<style>` goes last and reaches this component only. It can't have `{{ }}`: use `:style`,
  or `styles.css`.
- A finding is drawn by `finding.vue`. `finding-details` and `attack-paths` can't be replaced,
  because they only put findings and paths after each other. Replace `attack-path` instead.

### Make one of your own

Any other name is a new component. It is `<theme-NAME />` in templates, and in the `{{` menu of
reports with this theme. What people can set on it is in a second file:

```json
{
  "label": "Key figure",
  "description": "One number with what it is.",
  "icon": "hash",
  "properties": [
    { "key": "label", "label": "Label", "kind": "text", "default": "Hosts tested" },
    { "key": "value", "label": "Value", "kind": "number", "default": 12 }
  ]
}
```

```html
<!-- components/key-figure.vue -->
<p><b :style="{ color: s.accent }">{{ value }}</b> {{ label }}</p>

<style>
b { display: block; font-size: 30pt; line-height: 1; }
</style>
```

Properties are read by their name, or as `props.value`. Kinds: `text`, `textarea`, `number`,
`boolean`, `select` (with `options`), `color`, `date`, `rows` (with `columns`), `field`. Add
`"inline": true` for one that goes in the middle of a sentence. A component longer than a page needs
`data-flow` on its outermost element, or it is made smaller to fit.

A report with another theme shows a note where such a component was, and the check before delivery
[lists them](THEMES.md#components-and-section-types). One that every report should have belongs in the
library: **Library → Components** shows what your themes bring along, with **Copy to organisation**.

### What a built-in one works out

Every template can ask, also in the library and in `document.vue`:

```html
<p>{{ builtin("severity-summary", { show: "open" }).total }} findings are still open.</p>
```

The designer lists what each component has, beside its file. So does
`flawtrail-theme reference severity-summary`. These names stay the same in later versions of
Flawtrail; new ones can come.

### The names of the built-in ones

| Name | `component.…` |
|---|---|
| `severity-summary` | `figures`, `total`, `bar`, `summary` |
| `findings-table` | `columns`, `findings` |
| `attack-path` | `title`, `severity`, `severityLabel`, `color`, `onColor`, `outcome`, `steps` |
| `scope-table` | `columns`, `inScope`, `outOfScope` |
| `activity-log` | `columns`, `days`, `notes` |
| `severity-scale` | `columns`, `ratings` |
| `metric` | `label`, `value`, `unit`, `delta`, `trend`, `arrow`, `good`, `color`, `note`, `size` |
| `metric-row` | `metrics` |
| `status` | `text`, `status`, `tone`, `color`, `variant` |
| `progress` | `label`, `text`, `value`, `max`, `share`, `targetShare`, `tone`, `color`, `note` |
| `chart` | `type`, `title`, `unit`, `caption`, `showValues`, `height`, `series`, `points`, `total`, `lowest`, `highest`, `max` |
| `timeline` | `items` |
| `people` | `columns`, `showInitials`, `people` |
| `risk-matrix` | `rows`, `risks`, `showList` |
| `key-takeaways` | `title`, `points` |
| `quote` | `text`, `attribution`, `role` |
| `doc-info` | `rows` |
| `revision-history` | `title`, `columns`, `versions` |
| `field` | `key`, `label`, `text`, `filled` |
| `date` | `text`, `date` |

## Drawing

Templates can draw with SVG, from the same values as the text. This is a bar for
every finding, as long as its score:

```html
<svg viewBox="0 0 100 40" width="400" height="160" role="img" aria-label="Scores">
  <rect v-for="(f, i) in findings.slice(0, 8)" :y="i * 5" height="4"
    :width="f.cvss ? f.cvss.score * 10 : 1" :fill="'var(--d-sev-' + f.severity + ')'" />
</svg>
```

These do the sums. Shares and turns go from 0 to 1, clockwise from the top:

| | |
|---|---|
| `arc(cx, cy, r, from, to, inner)` | The `d` of a `<path>`: a piece of a ring, or a slice without `inner`. `arc(50, 50, 40, 0, 0.25, 28)` is the first quarter |
| `point(cx, cy, r, share)` | `x` and `y` of a point on a circle, for dots, ticks and labels |
| `sin(x)`, `cos(x)`, `PI` | For other curves. `2 * PI` is a whole turn |
| `clamp(min, value, max)` | Keeps a number between two others |
| `groupBy(findings, "system")` | `[{ key, items }]`. Takes a function too: `groupBy(findings, f => f.cwe)` |
| `severityCounts(findings)` | One for each severity: `severity`, `label`, `count`, `share`, `from`, `to`, `color`, `onColor` |
| `fitSize(text, width, largest, smallest)` | The largest font size that gets a text into the width, both in the same unit. An estimate, because no font is measured: leave some room |
| `contrast(hex, hex)` | From 1 to 21. Text needs 4.5, large text 3 |

The built-in `chart` draws columns, bars, lines, a donut and a gauge. In Word they are charts
whose numbers people can change, so use it when it does what you need.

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
library that it uses along. Its own are part of it.

A draft can hold unfinished code; the preview shows the last version that
worked. Publishing runs every template and component over a sample report and over one
without findings, and components also with odd properties. It is refused while anything fails, with
the file and the line. If a published theme
still fails on a real report, the PDF job fails with the template's name
instead of producing a broken report.

## In a Word file

A report downloaded as Word goes through the same templates. Headings, text, tables,
lists, pictures and the report's own components come along, in the colours and fonts
from the theme's settings. `styles.css` doesn't: Word can't read it, so text that it
hides is there in Word. Leave something out with `v-if="output.format !== 'docx'"` instead:
`output.format` is `docx` for Word, and `pdf` for the PDF and in previews. To see the Word file,
choose **Download draft as Word** in the theme's menu: it has the sample report in it.

When the two are very different, write a second template. `cover.docx.vue` stands in for `cover.vue`
in Word files, `document.docx.vue` for all pages, and `components/NAME.docx.vue` for a component:

```html
<!-- cover.docx.vue -->
<report-page kind="cover">
  <h1>{{ doc.title }}</h1>
  <p>{{ tokens.identity.companyName }}, {{ formatDate(doc.date) }}</p>
</report-page>
```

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
- **Curves that aren't part of a circle**, such as a coast, are worked out beforehand and stand in the
  template as lists of numbers. Rings, slices and places on a circle come from
  [the helpers](#drawing).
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
- `packages/renderer/src/theme/`: engine, components, CSS templates, scope, check
- `packages/core/src/component-contract.ts`: what `component` has for each built-in component. A test
  compares it with what they give
- `packages/renderer/test/fixtures/rings`: a small theme with all of it
- `apps/web/app/components/theme/`: the designer
