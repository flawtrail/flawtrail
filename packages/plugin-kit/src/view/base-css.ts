// The look of Flawtrail for a plugin's own screens: plain HTML gets it without
// any classes. Colours come from the page around the frame, so they follow
// light and dark. Text rather than a file, so every bundler carries it along.
export const VIEW_CSS = /* css */ String.raw`*, *::before, *::after { box-sizing: border-box; }
* { scrollbar-width: thin; scrollbar-color: var(--sk-line-strong) transparent; }
[hidden] { display: none !important; }
html { height: auto; background: transparent; }
@media (pointer: fine) { html[data-frame="page"] { scrollbar-gutter: stable; } }
html[data-frame="page"] body { max-width: var(--sk-page-width); margin: 0 auto; padding: calc(var(--sk-page-top) + 1px) var(--sk-page-gutter) 48px; }
body { margin: 0; padding: 1px; background: transparent; color: var(--sk-ink); font: 13.5px/1.55 "Flawtrail", system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
h1, h2, h3 { margin: 0 0 8px; line-height: 1.3; letter-spacing: -0.015em; }
h1 { font-size: 20px; }
h2 { font-size: 15px; }
h3 { font-size: 13.5px; }
p { margin: 0 0 10px; }
small, .muted { color: var(--sk-muted); font-size: 12px; }
a { color: var(--sk-accent); }
code, pre, kbd, textarea.code, input.code { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 12px; }
pre { margin: 0; padding: 10px 12px; overflow: auto; background: var(--sk-sunken); border-radius: 6px; white-space: pre-wrap; overflow-wrap: anywhere; }
label { display: block; margin-bottom: 4px; font-weight: 500; }
input:not([type="checkbox"], [type="radio"]), select, textarea { width: 100%; padding: 7px 10px; color: var(--sk-ink); background: var(--sk-panel); border: 1px solid var(--sk-line-strong); border-radius: 6px; font: inherit; }
input[type="color"] { width: 56px; height: 34px; padding: 4px; cursor: pointer; }
input[type="color"]::-webkit-color-swatch-wrapper { padding: 0; }
input[type="color"]::-webkit-color-swatch { border: 1px solid rgb(127 127 150 / 0.35); border-radius: 3px; }
input[type="color"]::-moz-color-swatch { border: 1px solid rgb(127 127 150 / 0.35); border-radius: 3px; }
textarea { min-height: 96px; resize: vertical; }
input::placeholder, textarea::placeholder { color: var(--sk-faint); }
button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; padding: 0 12px; color: var(--sk-ink); background: var(--sk-panel); border: 1px solid var(--sk-line-strong); border-radius: 6px; font: inherit; font-weight: 500; cursor: pointer; }
button:hover { background: var(--sk-hover); }
button.primary { color: var(--sk-accent-ink); background: var(--sk-accent); border-color: transparent; }
button.primary:hover { background: var(--sk-accent-hover); }
button:disabled { opacity: 0.55; cursor: default; }
:focus-visible { outline: 2px solid var(--sk-focus); outline-offset: 1px; }
table { width: 100%; border-collapse: collapse; }
th { color: var(--sk-muted); font-size: 12px; font-weight: 500; text-align: left; }
th, td { padding: 7px 8px; border-bottom: 1px solid var(--sk-line); vertical-align: top; }
hr { margin: 16px 0; border: 0; border-top: 1px solid var(--sk-line); }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.stack { display: grid; gap: 14px; }
.error { color: var(--sk-danger); }
.success { color: var(--sk-success); }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
@media (pointer: coarse) { button, input:not([type="checkbox"], [type="radio"]), select { min-height: 40px; } }`;
