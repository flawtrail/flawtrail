# How Flawtrail looks

Colours, sizes and the simple parts, as plain CSS, and the code that makes a whole look from one
company colour. It needs no Vue, no Tailwind and no other package, so a page outside the app can look
the same. The app itself gets them from here.

It isn't on npm. Install it from this repository, at a commit you have chosen:

```sh
pnpm add "github:flawtrail/flawtrail#<commit>&path:/packages/design"
```

It is TypeScript. Node doesn't run TypeScript from `node_modules`, so bundle it, with esbuild or Vite.

## On a page

```css
@import "@flawtrail/design/font-fallbacks.css"; /* what stands in until the fonts are there */
@import "@flawtrail/design/styles.css";
@import "@flawtrail/design/system.css"; /* only for a page that follows the browser */
```

```html
<html class="sk-system">
  <button class="sk-button sk-button-primary sk-button-md">Send</button>
  <span class="sk-severity sk-severity-high">High</span>
```

The fonts are Inter, Manrope and JetBrains Mono, from `@fontsource-variable`.

- **Light and dark:** the page is light, and dark inside `class="dark"`. With `system.css` and
  `<html class="sk-system">` it is what the browser is.
- **Your own styles win.** The parts lie in the layer `components`, and what stands in no layer is
  stronger. With layers of your own, name that one first: `@layer components, page;`
- **Text size, spacing and contrast** are attributes on `<html>`: `data-text-size="small | large | larger"`,
  `data-density="compact"` and `data-contrast="high"`.

| Part | Add |
|---|---|
| `sk-button`, also for a link | `sk-button-primary`, `-accent`, `-subtle`, `-ghost`, `-danger`; `-xs`, `-md`; `-square` for an icon alone |
| `sk-input`, for `input` and `textarea` | `aria-invalid="true"` when something is wrong |
| `sk-label`, `sk-help`, `sk-error` | |
| `sk-segmented` with a `label.sk-segmented-item` for each choice, and a radio button in it | `sk-segmented-xs`, `-full` |
| `sk-badge` | `sk-badge-info`, `-success`, `-warning`, `-danger`, `-attention`, `-accent`, `-muted` |
| `sk-severity` | `sk-severity-critical`, `-high`, `-medium`, `-low` |
| `sk-notice` with an icon and an element with the words | `sk-notice-danger`, `-info`; `-md` for the top of a page |
| `pre.sk-code-sample` | |

Every value is in [`tokens.css`](src/styles/tokens.css).

## A company's own look

```ts
import { lookCss, lookOf, menuClass } from "@flawtrail/design";

const look = lookOf({ accent: "#0f5c4d", tone: "tinted", menu: "colour", corners: "round" });
const css = lookCss(look, { system: true }); // put it after the style sheets
const bar = menuClass(look.menu); // the class of a menu in that colour
```

These are the choices under *Settings → Appearance*. What isn't one of them becomes the usual one, so
nothing that somebody typed becomes CSS. Text is moved lighter or darker until it can be read.

## When you change it

`pnpm --filter @flawtrail/design test` checks the contrast, and that `look.ts` and `tokens.css` say the
same. Did you change a dark colour? Add `-u`, which writes `system.css` again.
