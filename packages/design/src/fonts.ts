// Built-in document fonts. Every family here is self-hosted by the app
// (Fontsource packages imported by the web app's CSS), so the editor, the
// live preview and the PDF renderer all use the very same files and no font
// is fetched from a third party at render time.

export type FontCategory = "sans" | "serif" | "mono" | "display";

export interface BuiltinFont {
  /** The family name themes store. */
  family: string;
  /** CSS font-family value (Fontsource variable families end in "Variable"). */
  css: string;
  category: FontCategory;
  /** Weight range the files cover. */
  weights: [number, number];
  italic: boolean;
  note?: string;
}

export const BUILTIN_FONTS: BuiltinFont[] = [
  { family: "Schibsted Grotesk", css: "'Schibsted Grotesk Variable'", category: "sans", weights: [400, 900], italic: true, note: "Oslo-made grotesk, warm and editorial" },
  { family: "Inter", css: "'Inter Variable'", category: "sans", weights: [100, 900], italic: true, note: "Neutral workhorse for dense reports" },
  { family: "IBM Plex Sans", css: "'IBM Plex Sans Variable'", category: "sans", weights: [100, 700], italic: true, note: "Technical, engineered" },
  { family: "Source Sans 3", css: "'Source Sans 3 Variable'", category: "sans", weights: [200, 900], italic: true },
  { family: "Manrope", css: "'Manrope Variable'", category: "sans", weights: [200, 800], italic: false, note: "Geometric, modern" },
  { family: "Hanken Grotesk", css: "'Hanken Grotesk Variable'", category: "sans", weights: [100, 900], italic: true },
  { family: "Source Serif 4", css: "'Source Serif 4 Variable'", category: "serif", weights: [200, 900], italic: true, note: "Calm reading serif" },
  { family: "Lora", css: "'Lora Variable'", category: "serif", weights: [400, 700], italic: true },
  { family: "Fraunces", css: "'Fraunces Variable'", category: "display", weights: [100, 900], italic: true, note: "Expressive display serif" },
  { family: "Playfair Display", css: "'Playfair Display Variable'", category: "display", weights: [400, 900], italic: true },
  { family: "JetBrains Mono", css: "'JetBrains Mono Variable'", category: "mono", weights: [100, 800], italic: true },
];

const FALLBACK: Record<FontCategory, string> = {
  sans: "ui-sans-serif, system-ui, sans-serif",
  serif: "ui-serif, Georgia, serif",
  display: "ui-serif, Georgia, serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, monospace",
};

export function builtinFont(family: string): BuiltinFont | undefined {
  return BUILTIN_FONTS.find((f) => f.family === family);
}

/** Whether a font uploaded under this name would take the place of one of ours, also on the pages around the report. */
export const isBuiltinFontName = (family: string): boolean => BUILTIN_FONTS.some((f) => [f.family, `${f.family} variable`].some((name) => name.toLowerCase() === family.trim().toLowerCase()));

/**
 * CSS font-family stack for a theme family name: a built-in maps to its
 * self-hosted face, anything else is a custom (uploaded) family.
 */
export function fontStack(family: string, category: FontCategory = "sans"): string {
  const b = builtinFont(family);
  if (b) return `${b.css}, ${FALLBACK[b.category]}`;
  const safe = family.replace(/["'\\;{}<>]/g, "").trim() || "sans-serif";
  return `'${safe}', ${FALLBACK[category]}`;
}
