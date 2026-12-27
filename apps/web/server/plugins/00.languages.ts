import { addTexts } from "@flawtrail/i18n";
import all from "#texts/all";

// The server has every language: for pages, reports, emails and what it answers.
for (const [language, areas] of Object.entries(all)) for (const [area, texts] of Object.entries(areas)) addTexts(language, area, texts);

export default defineNitroPlugin(() => {});
