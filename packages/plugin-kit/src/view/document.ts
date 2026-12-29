import type { PluginView } from "../package.ts";
import { VIEW_CSS } from "./base-css.ts";
import { VIEW_RUNTIME } from "./runtime.ts";

/** The colours a screen gets from the page. */
export const VIEW_COLORS = ["bg", "panel", "raised", "sunken", "hover", "active", "ink", "ink-2", "muted", "faint", "line", "line-strong", "edge", "accent", "accent-hover", "accent-soft", "accent-ink", "focus", "success", "success-soft", "warning", "warning-soft", "danger", "danger-soft", "info", "info-soft", ...["critical", "high", "medium", "low", "info"].flatMap((s) => [`sev-${s}`, `sev-${s}-soft`, `sev-${s}-ink`])].map((c) => `--sk-${c}`);

/**
 * What the browser may do for a screen: run its one script, named by hash,
 * and nothing else. A hash rather than a nonce, which the script could read
 * and hand to a second document without the lock-down in runtime.ts.
 * `sandbox` also takes its origin away when someone opens the address by
 * itself, outside Flawtrail's frame.
 */
export const viewPolicy = (sha256: string) =>
  ["sandbox allow-scripts", "default-src 'none'", `script-src 'sha256-${sha256}'`, "style-src 'unsafe-inline'", "img-src data: blob:", "font-src data:", "media-src data: blob:", "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "frame-ancestors 'self'"].join("; ");

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** So the plugin's text can't end the element it is in. */
const inScript = (s: string) => s.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\x21--").replace(/\r\n?/g, "\n").replaceAll("\0", "\\0");
const inStyle = (s: string) => s.replace(/<\/(style)/gi, "<\\/$1");

/** Flawtrail's part and the plugin's as one script, so neither can run without the other. */
export const viewScript = (view: PluginView) => inScript(`${VIEW_RUNTIME}\n${view.script}`);

/** The page a screen's frame loads. */
export function viewDocument(view: PluginView, title: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${inStyle(VIEW_CSS)}</style>
<style>${inStyle(view.css)}</style>
</head>
<body>
${view.html}
<script type="module">${viewScript(view)}</script>
</body>
</html>
`;
}
