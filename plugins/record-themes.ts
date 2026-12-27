import { buildThemes, recordThemes } from "@flawtrail/plugin-kit/theme-folder";
import { THEMES } from "./official.ts";

// Puts the new versions of the themes in themes/ in versions.json. After that
// their contents can't change any more: the next change needs a new version.
//
//   pnpm themes:record

const built = await buildThemes(THEMES);
const fresh = built.filter((t) => t.isNew);
await recordThemes(THEMES, built);
console.log(fresh.length ? `Recorded ${fresh.map((t) => `${t.theme.id} ${t.theme.version}`).join(", ")}.` : "Every version is recorded already.");
