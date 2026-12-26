import { z } from "zod";
import { askedFieldsSchema } from "./fields";
import { ownFields, settingValue, themeCodeSchema, themeSettingValuesSchema } from "./theme-code";

// Report theme tokens — everything a company needs to brand its documents,
// as plain validated data. The visual designer edits these; the renderer
// turns them into CSS variables and layout choices. The built-in layouts are
// Vue components parameterised by tokens; a theme that needs its own layout
// carries a code package (theme-code.ts), interpreted by the same renderer.
//
// Schema evolution: every field has a default, so older exports and
// partially-specified imports parse into a complete theme.

const hex = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, "Use a hex colour like #1f5f73");

const assetRef = z.object({ assetId: z.string().min(1).max(64) }).nullable().default(null);
export type AssetRef = z.infer<typeof assetRef>;

const mm = (def: number, max = 80) => z.number().min(0).max(max).default(def);
const pt = (def: number, min = 5, max = 96) => z.number().min(min).max(max).default(def);

/** Token text for header/footer slots: {title} {subtitle} {page} {pages} {date} {version} {reference} {company} {label} {author} {field:key}. */
const slot = (def: string) => z.string().max(200).default(def);

const headingStyle = (size: number, weight: number, before: number, after: number) =>
  z
    .object({
      size: pt(size, 8, 72),
      weight: z.number().int().min(100).max(900).default(weight),
      color: z.enum(["heading", "primary", "accent", "text"]).default("heading"),
      transform: z.enum(["none", "uppercase", "smallcaps"]).default("none"),
      letterSpacing: z.number().min(-0.1).max(0.4).default(0),
      spaceBefore: pt(before, 0, 72),
      spaceAfter: pt(after, 0, 72),
      font: z.enum(["heading", "body"]).default("heading"),
    })
    .prefault({});

export const COVER_LAYOUTS = ["minimal", "band", "fullBleed", "split", "typographic"] as const;
export type CoverLayout = (typeof COVER_LAYOUTS)[number];

export const COVER_LAYOUT_META: Record<CoverLayout, { label: string; description: string }> = {
  minimal: { label: "Minimal", description: "Logo, generous white space, title low on the page" },
  band: { label: "Band", description: "A colour band carries the title across the page" },
  fullBleed: { label: "Full bleed", description: "Background image or colour edge to edge" },
  split: { label: "Split", description: "Image or colour on one side, text on the other" },
  typographic: { label: "Typographic", description: "Oversized title set as the design itself" },
};

export const PAGE_SIZES = {
  A4: { width: 210, height: 297 },
  A5: { width: 148, height: 210 },
  Letter: { width: 215.9, height: 279.4 },
} as const;
export type PageSize = keyof typeof PAGE_SIZES;

export const documentLabelSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,40}$/),
  name: z.string().min(1).max(40),
  color: hex.default("#ffffff"),
  background: hex.default("#1f2937"),
});
export type DocumentLabel = z.infer<typeof documentLabelSchema>;

export const customFontSchema = z.object({
  family: z.string().min(1).max(80),
  assetId: z.string().min(1).max(64),
  weight: z.string().regex(/^\d{3}( \d{3})?$/).default("400"),
  style: z.enum(["normal", "italic"]).default("normal"),
  format: z.enum(["woff2", "woff", "truetype", "opentype"]).default("woff2"),
});
export type CustomFont = z.infer<typeof customFontSchema>;

export const themeTokensSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  identity: z
    .object({
      companyName: z.string().max(120).default("Company"),
      logo: assetRef,
      logoInverse: assetRef,
      logoHeight: mm(11, 60),
    })
    .prefault({}),
  colors: z
    .object({
      primary: hex.default("#1f5a6e"),
      secondary: hex.default("#7d8b87"),
      accent: hex.default("#d9952f"),
      heading: hex.default("#172026"),
      text: hex.default("#232b30"),
      muted: hex.default("#5e676d"),
      background: hex.default("#ffffff"),
      surface: hex.default("#f1f4f5"),
      border: hex.default("#d9dfe1"),
      link: hex.default("#1f5a6e"),
      palette: z.array(hex).min(2).max(10).default(["#1f5a6e", "#d9952f", "#6f9aa8", "#3e6b52", "#a3b5bb", "#8a5a2b"]),
    })
    .prefault({}),
  fonts: z
    .object({
      heading: z.string().max(80).default("Schibsted Grotesk"),
      body: z.string().max(80).default("Source Serif 4"),
      mono: z.string().max(80).default("JetBrains Mono"),
      custom: z.array(customFontSchema).max(24).default([]),
    })
    .prefault({}),
  typography: z
    .object({
      baseSize: pt(10.5, 7, 16),
      lineHeight: z.number().min(1).max(2.4).default(1.55),
      paragraphSpacing: pt(7, 0, 36),
      justify: z.boolean().default(false),
      hyphenate: z.boolean().default(true),
      numberedHeadings: z.boolean().default(true),
      h1: headingStyle(22, 650, 0, 12),
      h2: headingStyle(15, 650, 20, 8),
      h3: headingStyle(12, 650, 14, 5),
      h4: headingStyle(10.5, 650, 10, 4),
    })
    .prefault({}),
  page: z
    .object({
      size: z.enum(["A4", "A5", "Letter"]).default("A4"),
      orientation: z.enum(["portrait", "landscape"]).default("portrait"),
      margins: z
        .object({ top: mm(26), right: mm(22), bottom: mm(24), left: mm(24) })
        .prefault({}),
      h1NewPage: z.boolean().default(true),
    })
    .prefault({}),
  cover: z
    .object({
      enabled: z.boolean().default(true),
      layout: z.enum(COVER_LAYOUTS).default("minimal"),
      background: hex.default("#ffffff"),
      textColor: hex.default("#172026"),
      accentColor: hex.default("#1f5a6e"),
      image: assetRef,
      imageOpacity: z.number().min(0).max(1).default(1),
      overlay: z.number().min(0).max(0.9).default(0),
      useInverseLogo: z.boolean().default(false),
      logoPosition: z.enum(["top-left", "top-right", "bottom-left", "bottom-right"]).default("top-left"),
      titleSize: pt(34, 16, 96),
      showSubtitle: z.boolean().default(true),
      showDate: z.boolean().default(true),
      showVersion: z.boolean().default(true),
      showCustomer: z.boolean().default(true),
      showAuthor: z.boolean().default(true),
      showReference: z.boolean().default(true),
      showLabel: z.boolean().default(true),
      fields: z.array(z.string().max(60)).max(8).default([]),
      footerText: z.string().max(300).default(""),
    })
    .prefault({}),
  toc: z
    .object({
      enabled: z.boolean().default(true),
      depth: z.number().int().min(1).max(4).default(2),
      leaders: z.enum(["dots", "line", "none"]).default("dots"),
      newPage: z.boolean().default(true),
    })
    .prefault({}),
  header: z
    .object({
      enabled: z.boolean().default(true),
      left: slot("{company}"),
      center: slot(""),
      right: slot("{title}"),
      divider: z.boolean().default(false),
      showLogo: z.boolean().default(false),
      fontSize: pt(8, 6, 14),
      color: hex.default("#5e676d"),
    })
    .prefault({}),
  footer: z
    .object({
      enabled: z.boolean().default(true),
      left: slot("{label}"),
      center: slot(""),
      right: slot("{page} / {pages}"),
      divider: z.boolean().default(false),
      showLogo: z.boolean().default(false),
      fontSize: pt(8, 6, 14),
      color: hex.default("#5e676d"),
    })
    .prefault({}),
  numbering: z
    .object({
      countCover: z.boolean().default(false),
      chromeOnToc: z.boolean().default(true),
    })
    .prefault({}),
  tables: z
    .object({
      style: z.enum(["lines", "grid", "minimal", "striped"]).default("lines"),
      headerBackground: hex.default("#eef2f3"),
      headerText: hex.default("#172026"),
      headerUppercase: z.boolean().default(false),
      stripe: hex.default("#f6f8f8"),
      borderColor: hex.default("#d9dfe1"),
      fontSize: pt(9.5, 6, 14),
      cellPadding: mm(2, 8),
    })
    .prefault({}),
  components: z
    .object({
      radius: z.number().min(0).max(16).default(3),
      calloutStyle: z.enum(["bar", "tinted", "outline"]).default("bar"),
      captionAlign: z.enum(["left", "center"]).default("left"),
      captionNumbering: z.boolean().default(true),
      info: hex.default("#2f6f8f"),
      success: hex.default("#3e6b52"),
      warning: hex.default("#b0832f"),
      danger: hex.default("#a8443a"),
    })
    .prefault({}),
  severity: z
    .object({
      // The app's severity colours, validated as a set for colour-blind
      // separation. Labels on solid chips pick white or dark text by contrast.
      critical: hex.default("#8f1f55"),
      high: hex.default("#cc3f1d"),
      medium: hex.default("#dba728"),
      low: hex.default("#3473b5"),
      info: hex.default("#7b868c"),
      /** How severities appear in tables and finding headers. */
      style: z.enum(["tinted", "solid", "text"]).default("tinted"),
    })
    .prefault({}),
  watermark: z
    .object({
      enabled: z.boolean().default(true),
      mode: z.enum(["drafts", "always"]).default("drafts"),
      text: z.string().max(40).default("DRAFT"),
      color: hex.default("#172026"),
      opacity: z.number().min(0.02).max(0.5).default(0.06),
      angle: z.number().min(-90).max(90).default(-35),
    })
    .prefault({}),
  labels: z
    .array(documentLabelSchema)
    .max(12)
    .default([
      { key: "internal", name: "Internal", color: "#ffffff", background: "#1f5a6e" },
      { key: "confidential", name: "Confidential", color: "#ffffff", background: "#a8443a" },
      { key: "strictly-confidential", name: "Strictly confidential", color: "#ffffff", background: "#6b1d2a" },
    ]),
  /** What testers fill in on every finding for this theme, on top of the built-in facts. */
  findingFields: askedFieldsSchema.default([]),
  /** The theme's own templates, styles and settings; null uses the built-in layout. */
  code: themeCodeSchema.nullable().default(null),
  /** Values of the settings `code` declares, by key. */
  settings: themeSettingValuesSchema.default({}),
});

export type ThemeTokens = z.infer<typeof themeTokensSchema>;

/** Parse anything into complete theme tokens (defaults fill the gaps). */
export function parseThemeTokens(input: unknown): ThemeTokens {
  return themeTokensSchema.parse(input ?? {});
}

export function safeParseThemeTokens(input: unknown) {
  return themeTokensSchema.safeParse(input ?? {});
}

export const DEFAULT_THEME_TOKENS: ThemeTokens = parseThemeTokens({});

export function pageDimensions(t: Pick<ThemeTokens, "page">): { width: number; height: number } {
  const s = PAGE_SIZES[t.page.size];
  return t.page.orientation === "landscape" ? { width: s.height, height: s.width } : { width: s.width, height: s.height };
}

/** Every asset id a theme references (logos, cover image, fonts, the image settings of its code). */
export function themeAssetIds(t: ThemeTokens): string[] {
  const images = ownFields(t.code).filter((f) => f.type === "image").map((f) => String(settingValue(f, t.settings)));
  const ids = [t.identity.logo?.assetId, t.identity.logoInverse?.assetId, t.cover.image?.assetId, ...t.fonts.custom.map((f) => f.assetId), ...images];
  return [...new Set(ids.filter((x): x is string => !!x))];
}

/** The same theme with its logos, pictures and fonts somewhere else. What has no new place is left out. */
export function moveThemeAssets(input: ThemeTokens, to: ReadonlyMap<string, string>): ThemeTokens {
  const t = structuredClone(input);
  const move = (ref: AssetRef): AssetRef => (ref && to.has(ref.assetId) ? { assetId: to.get(ref.assetId)! } : null);
  t.identity.logo = move(t.identity.logo);
  t.identity.logoInverse = move(t.identity.logoInverse);
  t.cover.image = move(t.cover.image);
  t.fonts.custom = t.fonts.custom.filter((f) => to.has(f.assetId)).map((f) => ({ ...f, assetId: to.get(f.assetId)! }));
  for (const f of ownFields(t.code)) {
    if (f.type !== "image" || t.settings[f.key] === undefined) continue;
    const moved = to.get(String(t.settings[f.key]));
    if (moved) t.settings[f.key] = moved;
    else delete t.settings[f.key];
  }
  return t;
}

/** Theme export file. Assets travel inline so the file is self-contained. */
export const themeExportSchema = z.object({
  format: z.literal("flawtrail-theme"),
  formatVersion: z.literal(1),
  name: z.string().min(1).max(120),
  description: z.string().max(500).default(""),
  exportedAt: z.string(),
  tokens: z.unknown(),
  assets: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().max(200),
        mime: z.string().max(100),
        data: z.string(), // base64
      }),
    )
    .max(40)
    .default([]),
  /** The components its code uses (customComponentInputSchema). */
  components: z.array(z.unknown()).max(40).default([]),
});
export type ThemeExport = z.infer<typeof themeExportSchema>;
