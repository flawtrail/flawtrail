// From JavaScript, so that Vite rewrites the addresses of the font files. The
// browser fetches only the ones a page uses.
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";
import inter from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url";
import manrope from "@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2?url";

export default defineNuxtPlugin(() => {
  if (import.meta.server) useHead({ link: [inter, manrope].map((href) => ({ rel: "preload" as const, as: "font" as const, type: "font/woff2", href, crossorigin: "anonymous" as const })) });
});
