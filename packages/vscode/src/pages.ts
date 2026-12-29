import { randomBytes } from "node:crypto";

// The pages the extension shows. Each may load what it names, and nothing else.

const text = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (rules: string, nonce: string, style: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; ${rules}">
<style nonce="${nonce}">${style}</style>
</head>
<body>${body}</body>
</html>`;

/** While the kit starts. */
export const waitingPage = (name: string): string => page("", randomBytes(16).toString("hex"), "p { padding: 1rem; }", `<p role="status">Starting the preview of ${text(name)} …</p>`);

/**
 * The kit's own page in a frame. It says there whether VS Code is dark, and gives the frame one
 * end of a channel for the inspector: only the frame, only at its own address, and with a word
 * that the frame knows from the end of that. This page passes on what comes through the channel,
 * and both ends look at each message (packages/theme-kit/src/inspection.ts).
 */
export function previewPage(name: string, url: string, session: string): string {
  const nonce = randomBytes(16).toString("hex");
  return page(
    `frame-src ${new URL(url).origin}; script-src 'nonce-${nonce}'`,
    nonce,
    "html, body, iframe { width: 100%; height: 100%; margin: 0; padding: 0; border: 0; } body { overflow: hidden; } iframe { display: block; }",
    `<iframe title="Preview of ${text(name)}" sandbox="allow-scripts allow-same-origin allow-downloads"></iframe>
<script nonce="${nonce}">
const frame = document.querySelector("iframe");
const show = () => {
  const { classList } = document.body;
  const src = ${JSON.stringify(url).replaceAll("<", "\\u003c")} + (classList.contains("vscode-light") || classList.contains("vscode-high-contrast-light") ? "#light" : "#dark") + "&session=${session}";
  if (frame.src !== src) frame.src = src;
};
const code = acquireVsCodeApi();
let port;
frame.addEventListener("load", () => {
  const { port1, port2 } = new MessageChannel();
  port?.close();
  port = port1;
  port.onmessage = (e) => code.postMessage(e.data);
  frame.contentWindow.postMessage({ say: "hello", session: "${session}" }, "${new URL(url).origin}", [port2]);
});
// From the extension. A frame can send something here too, and has another origin.
addEventListener("message", (e) => e.origin === origin && port?.postMessage(e.data));
new MutationObserver(show).observe(document.body, { attributeFilter: ["class"] });
show();
</script>`,
  );
}

/** The inspector in its panel. `source` is where VS Code serves the extension's own files from. */
export const inspectorPage = (source: string, script: string, style: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${source}; style-src ${source}">
<link rel="stylesheet" href="${text(style)}">
<script type="module" src="${text(script)}"></script>
</head>
<body><div id="app"></div></body>
</html>`;

/** Pictures of all pages, below each other. `source` is where VS Code serves them from. */
export function sheetsPage(name: string, source: string, sheets: { title: string; src: string }[]): string {
  return page(
    `img-src ${source}`,
    randomBytes(16).toString("hex"),
    "h1 { font-size: 1.4em; } h2 { font-size: 1.1em; margin: 2em 0 0.5em; } img { max-width: 100%; }",
    `<h1>${text(name)}</h1>\n${sheets.map((s) => `<h2>${text(s.title)}</h2>\n<img src="${text(s.src)}" alt="Every page of ${text(s.title)}" loading="lazy">`).join("\n")}`,
  );
}
