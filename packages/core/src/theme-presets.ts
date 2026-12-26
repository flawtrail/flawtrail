import { FATHOM_THEME_CODE } from "./theme-fathom";
import { FLAWTRAIL_THEME_CODE } from "./theme-flawtrail";
import { ASSURANCE_THEME_CODE } from "./theme-packages";
import { PERIMETER_THEME_CODE } from "./theme-perimeter";

/** Starting points offered when creating a theme. */
export const THEME_PRESETS: { key: string; name: string; description: string; tokens: unknown }[] = [
  {
    key: "nordic",
    name: "Nordic",
    description: "Serif body, grotesk headings, fjord blue. The default.",
    tokens: {},
  },
  {
    key: "corporate",
    name: "Corporate",
    description: "All-sans, band cover, grid tables. Safe for any brand.",
    tokens: {
      colors: { primary: "#14365d", accent: "#e07a2e", heading: "#14365d", link: "#14365d", palette: ["#14365d", "#e07a2e", "#5c8ab8", "#9bb7d4", "#2f7d6d", "#c9a227"] },
      fonts: { heading: "Inter", body: "Inter" },
      typography: { baseSize: 10, lineHeight: 1.5, h1: { size: 20, weight: 700, color: "primary" }, h2: { size: 14, weight: 700, color: "primary" } },
      cover: { layout: "band", accentColor: "#14365d" },
      tables: { style: "grid", headerBackground: "#14365d", headerText: "#ffffff" },
      components: { calloutStyle: "tinted" },
    },
  },
  {
    key: "editorial",
    name: "Editorial",
    description: "Typographic cover, display serif, generous margins.",
    tokens: {
      colors: { primary: "#22302b", accent: "#4f6b3a", heading: "#1b2420", link: "#3d5a6c", surface: "#f2f4f1", border: "#d8ddd6" },
      fonts: { heading: "Fraunces", body: "Source Serif 4" },
      typography: { baseSize: 11, lineHeight: 1.6, justify: true, numberedHeadings: false, h1: { size: 28, weight: 500 }, h2: { size: 17, weight: 600 } },
      page: { margins: { top: 30, right: 28, bottom: 28, left: 28 } },
      cover: { layout: "typographic", titleSize: 54 },
      tables: { style: "minimal" },
    },
  },
  {
    key: "technical",
    name: "Technical",
    description: "Plex family, numbered everything, striped tables.",
    tokens: {
      colors: { primary: "#2c4a63", accent: "#c2702b", heading: "#1a242c", text: "#26313a", link: "#2c4a63", palette: ["#2c4a63", "#4f8a8b", "#c2702b", "#7a8fa3", "#5d7552", "#a8443a"] },
      fonts: { heading: "IBM Plex Sans", body: "IBM Plex Sans", mono: "JetBrains Mono" },
      typography: { baseSize: 9.5, lineHeight: 1.5 },
      cover: { layout: "split", accentColor: "#2c4a63" },
      tables: { style: "striped" },
      toc: { depth: 3 },
    },
  },
  {
    key: "assurance",
    name: "Assurance",
    description: "Its own layout, written as code: findings on the cover, rating blocks, a contact page.",
    tokens: {
      colors: { primary: "#143c3a", accent: "#e0a526", heading: "#122625", text: "#24302f", link: "#17605c", surface: "#eff3f2", border: "#d3dcda", palette: ["#143c3a", "#e0a526", "#5b8f8a", "#a3482f", "#8fa9a6", "#6a6f3d"] },
      fonts: { heading: "Hanken Grotesk", body: "Hanken Grotesk" },
      typography: { baseSize: 10, lineHeight: 1.5, h1: { size: 24, weight: 700 }, h2: { size: 15, weight: 700 } },
      code: ASSURANCE_THEME_CODE,
    },
  },
  {
    key: "fathom",
    name: "Fathom",
    description: "A sea chart of the findings: the deeper, the more serious. Attack paths are drawn as courses, scores are put in words.",
    tokens: {
      colors: { primary: "#0b2c49", secondary: "#1f6a8c", accent: "#c2187a", heading: "#0b2740", text: "#22333f", muted: "#566a77", link: "#17597a", surface: "#eef5f7", border: "#cfdde2", palette: ["#0b2c49", "#1f6a8c", "#c2187a", "#5fa6bf", "#d9b44a", "#a3cfdd"] },
      fonts: { heading: "Source Serif 4", body: "Source Sans 3" },
      typography: {
        baseSize: 10.5,
        lineHeight: 1.5,
        h1: { size: 26, weight: 500, letterSpacing: -0.015, spaceBefore: 34, spaceAfter: 12 },
        h2: { size: 15, weight: 550, spaceBefore: 22, spaceAfter: 7 },
        h3: { size: 12, weight: 600 },
      },
      page: { margins: { top: 24, right: 20, bottom: 24, left: 20 }, h1NewPage: false },
      tables: { style: "minimal", borderColor: "#cfdde2", headerBackground: "#eef5f7", stripe: "#f5f9fa" },
      components: { radius: 0, calloutStyle: "tinted" },
      severity: { critical: "#0b2c49", high: "#1f6a8c", medium: "#5fa6bf", low: "#a3cfdd", info: "#d3e8ee", style: "solid" },
      toc: { leaders: "none" },
      code: FATHOM_THEME_CODE,
    },
  },
  {
    key: "perimeter",
    name: "Perimeter",
    description: "For firms that test others: a floor plan with every finding as an open door, how you got in, and a statement the customer can show.",
    tokens: {
      colors: { primary: "#16140f", secondary: "#2a35d8", accent: "#ffd21c", heading: "#16140f", text: "#2b2922", muted: "#68645a", link: "#2a35d8", surface: "#f6f4ec", border: "#d9d5c8", palette: ["#16140f", "#ffd21c", "#2a35d8", "#d9361a", "#8b867a", "#f0922b"] },
      fonts: { heading: "Schibsted Grotesk", body: "Schibsted Grotesk" },
      typography: {
        baseSize: 10,
        lineHeight: 1.5,
        h1: { size: 28, weight: 900, letterSpacing: -0.035, spaceBefore: 36, spaceAfter: 12 },
        h2: { size: 16, weight: 800, spaceBefore: 22, spaceAfter: 7 },
        h3: { size: 12, weight: 750 },
      },
      page: { margins: { top: 26, right: 20, bottom: 26, left: 20 }, h1NewPage: false },
      tables: { style: "minimal", borderColor: "#d9d5c8", headerBackground: "#f6f4ec", stripe: "#faf9f4" },
      components: { radius: 0, calloutStyle: "tinted" },
      severity: { critical: "#7d0d1c", high: "#d9361a", medium: "#f0922b", low: "#4d7f92", info: "#c2c8ca", style: "solid" },
      code: PERIMETER_THEME_CODE,
    },
  },
  {
    key: "flawtrail",
    name: "Flawtrail",
    description: "The product's own look: every finding is a dot on the logo's trail, red until somebody works on it and green when it is fixed.",
    tokens: {
      colors: { primary: "#6046d8", secondary: "#8f7eea", accent: "#db4439", heading: "#1c1d38", text: "#34374e", muted: "#636a81", link: "#5035c8", surface: "#f1f0ff", border: "#d9d6f5", palette: ["#6046d8", "#db4439", "#f0a830", "#0e9a6b", "#aaa9ec", "#303478"] },
      fonts: { heading: "Manrope", body: "Inter" },
      typography: {
        baseSize: 10,
        lineHeight: 1.55,
        h1: { size: 26, weight: 800, letterSpacing: -0.035, spaceBefore: 34, spaceAfter: 11 },
        h2: { size: 15, weight: 750, letterSpacing: -0.02, spaceBefore: 24, spaceAfter: 7 },
        h3: { size: 12, weight: 750, letterSpacing: -0.012 },
      },
      page: { margins: { top: 26, right: 22, bottom: 25, left: 22 }, h1NewPage: false },
      tables: { style: "minimal", borderColor: "#d9d6f5", headerBackground: "#f1f0ff", headerText: "#1c1d38", stripe: "#f8f7ff" },
      components: { radius: 6, calloutStyle: "tinted", info: "#6046d8", success: "#0e9a6b", warning: "#b87a10", danger: "#db4439" },
      // Shades of the logo's purple: red, amber and green say how far a finding has come.
      severity: { critical: "#241a66", high: "#4c34b8", medium: "#7b66e3", low: "#b3a7f2", info: "#dcd7fa", style: "solid" },
      code: FLAWTRAIL_THEME_CODE,
    },
  },
];
