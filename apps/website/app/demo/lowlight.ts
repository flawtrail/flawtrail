import json from "highlight.js/lib/languages/json";

// In place of "lowlight" (see nuxt.config.ts), with less in it.
export { createLowlight } from "#lowlight";
export const common = { json };
