import schibstedGrotesk from "@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2?url";
import inter from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url";
import ibmPlexSans from "@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2?url";
import sourceSans3 from "@fontsource-variable/source-sans-3/files/source-sans-3-latin-wght-normal.woff2?url";
import manrope from "@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2?url";
import hankenGrotesk from "@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2?url";
import sourceSerif4 from "@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2?url";
import lora from "@fontsource-variable/lora/files/lora-latin-wght-normal.woff2?url";
import { uiFonts } from "@flawtrail/core";

// The browser fetches the typefaces of the app together with the styles, instead
// of after it has read them (app.vue). Screens of plugins get theirs from here too.
const FILES: Record<string, string> = {
  "Schibsted Grotesk": schibstedGrotesk,
  Inter: inter,
  "IBM Plex Sans": ibmPlexSans,
  "Source Sans 3": sourceSans3,
  Manrope: manrope,
  "Hanken Grotesk": hankenGrotesk,
  "Source Serif 4": sourceSerif4,
  Lora: lora,
};

export const fontPreloads = (typeface: string) =>
  uiFonts(typeface).flatMap((family) => (FILES[family] ? [{ rel: "preload" as const, as: "font" as const, type: "font/woff2", href: FILES[family], crossorigin: "anonymous" as const }] : []));
