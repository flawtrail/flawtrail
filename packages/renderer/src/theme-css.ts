import { fontStack, pageDimensions, builtinFont, ownFields, settingValue, type ThemeTokens } from "@flawtrail/core";
import { defaultAssetUrl } from "./context";

// Theme tokens → CSS. Tokens become custom properties on the document root
// (`.sk-doc`); the static stylesheet (styles/document.css) consumes them, so
// a theme change re-styles the editor, the preview and the PDF identically
// without touching any layout code.

type Heading = ThemeTokens["typography"]["h1"];

function headingColor(t: ThemeTokens, h: Heading): string {
  switch (h.color) {
    case "primary":
      return t.colors.primary;
    case "accent":
      return t.colors.accent;
    case "text":
      return t.colors.text;
    default:
      return t.colors.heading;
  }
}

/** White or near-black, whichever reads better on a solid fill of this colour. */
export function labelOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#ffffff";
  const n = parseInt(m[1]!, 16);
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  const dark = 0.0118; // #111619
  return (1.05 / (l + 0.05)) >= (l + 0.05) / (dark + 0.05) ? "#ffffff" : "#111619";
}

function categoryOf(family: string, fallback: "sans" | "serif" | "mono"): "sans" | "serif" | "mono" | "display" {
  return builtinFont(family)?.category ?? fallback;
}

/** CSS custom properties for a theme (usable as an inline style object too). */
export function themeVars(t: ThemeTokens): Record<string, string> {
  const page = pageDimensions(t);
  const m = t.page.margins;
  const vars: Record<string, string> = {
    "--d-primary": t.colors.primary,
    "--d-secondary": t.colors.secondary,
    "--d-accent": t.colors.accent,
    "--d-heading": t.colors.heading,
    "--d-text": t.colors.text,
    "--d-muted": t.colors.muted,
    "--d-bg": t.colors.background,
    "--d-surface": t.colors.surface,
    "--d-border": t.colors.border,
    "--d-link": t.colors.link,
    "--d-font-heading": fontStack(t.fonts.heading, categoryOf(t.fonts.heading, "sans") as "sans"),
    "--d-font-body": fontStack(t.fonts.body, categoryOf(t.fonts.body, "serif") as "serif"),
    "--d-font-mono": fontStack(t.fonts.mono, "mono"),
    "--d-size": `${t.typography.baseSize}pt`,
    "--d-lh": String(t.typography.lineHeight),
    "--d-para": `${t.typography.paragraphSpacing}pt`,
    "--d-radius": `${t.components.radius}px`,
    "--d-info": t.components.info,
    "--d-success": t.components.success,
    "--d-warning": t.components.warning,
    "--d-danger": t.components.danger,
    "--d-sev-critical": t.severity.critical,
    "--d-sev-high": t.severity.high,
    "--d-sev-medium": t.severity.medium,
    "--d-sev-low": t.severity.low,
    "--d-sev-info": t.severity.info,
    "--d-sev-critical-on": labelOn(t.severity.critical),
    "--d-sev-high-on": labelOn(t.severity.high),
    "--d-sev-medium-on": labelOn(t.severity.medium),
    "--d-sev-low-on": labelOn(t.severity.low),
    "--d-sev-info-on": labelOn(t.severity.info),
    "--d-caption-align": t.components.captionAlign,
    "--d-table-head-bg": t.tables.headerBackground,
    "--d-table-head-ink": t.tables.headerText,
    "--d-table-stripe": t.tables.stripe,
    "--d-table-border": t.tables.borderColor,
    "--d-table-size": `${t.tables.fontSize}pt`,
    "--d-table-pad": `${t.tables.cellPadding}mm`,
    "--d-table-transform": t.tables.headerUppercase ? "uppercase" : "none",
    "--d-page-w": `${page.width}mm`,
    "--d-page-h": `${page.height}mm`,
    "--d-m-top": `${m.top}mm`,
    "--d-m-right": `${m.right}mm`,
    "--d-m-bottom": `${m.bottom}mm`,
    "--d-m-left": `${m.left}mm`,
    "--d-content-w": `${page.width - m.left - m.right}mm`,
    "--d-content-h": `${page.height - m.top - m.bottom}mm`,
    "--d-header-size": `${t.header.fontSize}pt`,
    "--d-header-ink": t.header.color,
    "--d-footer-size": `${t.footer.fontSize}pt`,
    "--d-footer-ink": t.footer.color,
    "--d-logo-h": `${t.identity.logoHeight}mm`,
    "--d-cover-bg": t.cover.background,
    "--d-cover-ink": t.cover.textColor,
    "--d-cover-accent": t.cover.accentColor,
    "--d-cover-title": `${t.cover.titleSize}pt`,
    "--d-cover-image-opacity": String(t.cover.imageOpacity),
    "--d-cover-overlay": String(t.cover.overlay),
    "--d-wm-color": t.watermark.color,
    "--d-wm-opacity": String(t.watermark.opacity),
    "--d-wm-angle": `${t.watermark.angle}deg`,
  };
  t.colors.palette.forEach((c, i) => (vars[`--d-c${i + 1}`] = c));
  for (const level of [1, 2, 3, 4] as const) {
    const h = t.typography[`h${level}`];
    vars[`--d-h${level}-size`] = `${h.size}pt`;
    vars[`--d-h${level}-weight`] = String(h.weight);
    vars[`--d-h${level}-color`] = headingColor(t, h);
    vars[`--d-h${level}-transform`] = h.transform === "uppercase" ? "uppercase" : "none";
    vars[`--d-h${level}-variant`] = h.transform === "smallcaps" ? "all-small-caps" : "normal";
    vars[`--d-h${level}-ls`] = `${h.letterSpacing}em`;
    vars[`--d-h${level}-before`] = `${h.spaceBefore}pt`;
    vars[`--d-h${level}-after`] = `${h.spaceAfter}pt`;
    vars[`--d-h${level}-font`] = h.font === "body" ? "var(--d-font-body)" : "var(--d-font-heading)";
  }
  return vars;
}

/** Attributes the root element carries so CSS can switch variants. */
export function themeDataAttrs(t: ThemeTokens): Record<string, string> {
  return {
    "data-table-style": t.tables.style,
    "data-callout-style": t.components.calloutStyle,
    "data-severity-style": t.severity.style,
    "data-justify": t.typography.justify ? "true" : "false",
    "data-hyphenate": t.typography.hyphenate ? "true" : "false",
    "data-numbered": t.typography.numberedHeadings ? "true" : "false",
    "data-toc-leaders": t.toc.leaders,
  };
}

function cssString(s: string): string {
  return `"${s.replace(/["\\\n\r]/g, "")}"`;
}

/** @font-face rules for uploaded fonts. */
export function fontFaceCss(t: ThemeTokens, assetUrl: (id: string) => string = defaultAssetUrl): string {
  return t.fonts.custom
    .map((f) => {
      const url = assetUrl(f.assetId).replace(/[()"'\\\s]/g, "");
      return `@font-face{font-family:${cssString(f.family)};src:url(${url}) format("${f.format}");font-weight:${f.weight};font-style:${f.style};font-display:block;}`;
    })
    .join("\n");
}

/** A complete stylesheet for one theme, scoped to `scope`. */
export function themeCss(t: ThemeTokens, opts: { scope?: string; assetUrl?: (id: string) => string } = {}): string {
  const scope = opts.scope ?? ".sk-doc";
  const vars = Object.entries(themeVars(t))
    .map(([k, v]) => `${k}:${v};`)
    .join("");
  return `${fontFaceCss(t, opts.assetUrl)}\n${scope}{${vars}}`;
}

/** Font families a theme uses, for document.fonts.load() before measuring. */
export function themeFontLoads(t: ThemeTokens): string[] {
  const own = ownFields(t.code).filter((f) => f.type === "font").map((f) => String(settingValue(f, t.settings)));
  const fams = new Set([t.fonts.heading, t.fonts.body, t.fonts.mono, ...own].filter(Boolean));
  const out: string[] = [];
  for (const fam of fams) {
    const css = fontStack(fam).split(",")[0]!.trim();
    out.push(`400 12px ${css}`, `700 12px ${css}`, `italic 400 12px ${css}`);
  }
  return out;
}
