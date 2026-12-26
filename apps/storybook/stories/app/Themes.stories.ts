import type { Meta } from "@storybook/vue3-vite";
import { ref } from "vue";
import { COVER_LAYOUTS, THEME_PRESETS, parseThemeTokens } from "@flawtrail/core";
import { show } from "../show";

// For choosing and changing how something looks.
const meta: Meta = { title: "App/Themes" };
export default meta;

const look = (key: string) => ({ tokens: parseThemeTokens({ ...(THEME_PRESETS.find((p) => p.key === key)!.tokens as object), identity: { companyName: "Fjellvakt Security" } }), components: [], includes: [], assets: {}, fonts: [] });

/** The cover of a theme, small. */
export const ThemeSwatch = show(`<div class="flex items-end gap-4"><ThemeSwatch v-for="l in COVER_LAYOUTS" :key="l" :layout="l" primary="#1f5a6e" :title="l" /><ThemeSwatch layout="band" primary="#a8443a" :size="60" /></div>`, () => ({ COVER_LAYOUTS }));

/** Two pages of a sample report in a theme. */
export const ThemeCard = show(
  `<ul class="grid max-w-3xl gap-5 sm:grid-cols-2"><ThemeCard v-for="p in presets" :key="p.key" :name="p.name" by="Built in" :description="p.description" :look="() => look(p.key)" :installed="p.key === 'nordic'" /></ul>`,
  () => ({ presets: THEME_PRESETS.slice(0, 2), look }),
);

export const ThemePages = show(`<div class="mx-auto max-w-[540px]"><ThemePages :look="look" /></div>`, () => ({ look: look("nordic") }));

export const ThemeNotice = show(`
  <div class="rounded-md border border-line bg-panel">
    <ThemeNotice icon="history">You are looking at version 4, from 12 November.<template #action><Button size="xs">Back to the draft</Button></template></ThemeNotice>
    <ThemeNotice icon="circle-alert" tone="danger">The draft was changed in another window. Load it again before you go on.</ThemeNotice>
  </div>`);

/** A part of a settings panel. */
export const ThemeGroup = show(
  `<div class="w-80 rounded-md border border-line bg-panel"><ThemeGroup title="Typefaces" help="For headings and for text."><ThemeFontSelect v-model="heading" label="Headings" :custom="[]" /><ThemeFontSelect v-model="body" label="Body" :custom="[]" /></ThemeGroup><ThemeGroup title="Chart series"><ColorField model-value="#1f5a6e" label="First" /></ThemeGroup></div>`,
  () => ({ heading: ref("Schibsted Grotesk"), body: ref("Source Serif 4") }),
);

export const ThemeFontSelect = show(
  `<div class="grid max-w-xs gap-5"><ThemeFontSelect v-model="text" label="Body" :custom="[{ family: 'Nordlys Sans' }]" /><ThemeFontSelect v-model="code" label="Code" :custom="[]" filter="mono" /><ThemeFontSelect model-value="Gone Grotesk" label="No longer there" :custom="[]" /></div>`,
  () => ({ text: ref("Source Serif 4"), code: ref("JetBrains Mono") }),
);

/** One of a few looks, each with a picture of itself. */
export const LookChoice = show(
  `<LookChoice v-model="corners" label="Corners" help="Of buttons, fields and cards." :options="[{ label: 'Square', value: 'square' }, { label: 'Soft', value: 'soft' }, { label: 'Round', value: 'round' }]"><template #default="{ value }"><span class="size-4 border-2 border-current" :style="{ borderRadius: { square: '0', soft: '4px', round: '8px' }[value] }" /></template></LookChoice>`,
  () => ({ corners: ref("soft") }),
);
