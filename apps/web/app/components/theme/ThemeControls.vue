<script setup lang="ts">
import { toast } from "@flawtrail/ui";
import { COVER_LAYOUTS, COVER_LAYOUT_META, DEFAULT_THEME_TOKENS, SEVERITIES, SEVERITY_META, type CustomFont, type ThemeSection, type ThemeTokens } from "@flawtrail/core";

// Every control in the theme designer, one section at a time. Edits mutate the
// draft tokens in place; the page autosaves and the preview re-renders.

const props = defineProps<{ section: ThemeSection; fields: { key: string; label: string }[] }>();
const t = defineModel<ThemeTokens>({ required: true });

const swatches = computed(() => themeSwatches(t.value));
const pct = (v: number) => `${Math.round(v * 100)} %`;

// ── Headings ──
const heading = ref<"h1" | "h2" | "h3" | "h4">("h1");
const H = computed(() => t.value.typography[heading.value]);
const weights = [300, 400, 500, 600, 650, 700, 800, 900].map((w) => ({ label: String(w), value: String(w) }));

// ── Palette ──
function addPaletteColour() {
  if (t.value.colors.palette.length < 10) t.value.colors.palette.push(t.value.colors.secondary);
}

// ── Custom fonts ──
const fontInput = ref<HTMLInputElement>();
const fontForm = reactive({ family: "", weight: "400", style: "normal" as "normal" | "italic" });
const fontBusy = ref(false);
const FORMAT: Record<string, CustomFont["format"]> = { "font/woff2": "woff2", "font/woff": "woff", "font/ttf": "truetype", "font/otf": "opentype" };
async function uploadFont(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = "";
  if (!file) return;
  const family = fontForm.family.trim() || file.name.replace(/\.(woff2?|ttf|otf)$/i, "").replace(/[-_](regular|bold|italic|medium|light|semibold|black|\d{3})+$/i, "").replace(/[-_]+/g, " ");
  fontBusy.value = true;
  try {
    const a = await uploadAsset(file, "font");
    t.value.fonts.custom.push({ family, assetId: a.id, weight: fontForm.weight, style: fontForm.style, format: FORMAT[a.mime] ?? "woff2" });
    fontForm.family = family;
    toast.success(`Added ${family} ${fontForm.weight}${fontForm.style === "italic" ? " italic" : ""}`);
  } catch (err) {
    toast.error((err as Error).message);
  } finally {
    fontBusy.value = false;
  }
}

// ── Labels ──
function slug(s: string) {
  return s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "label";
}
function addLabel() {
  let key = "restricted";
  for (let i = 2; t.value.labels.some((l) => l.key === key); i++) key = `restricted-${i}`;
  t.value.labels.push({ key, name: "Restricted", color: "#ffffff", background: "#6b4a8a" });
}

// ── Severity ──
const severityDefaults = computed(() => SEVERITIES.every((s) => t.value.severity[s] === DEFAULT_THEME_TOKENS.severity[s]));
function resetSeverity() {
  for (const s of SEVERITIES) t.value.severity[s] = DEFAULT_THEME_TOKENS.severity[s];
}

// ── Cover fields ──
function toggleCoverField(key: string, on: boolean) {
  const f = t.value.cover.fields;
  if (on && !f.includes(key) && f.length < 8) f.push(key);
  if (!on) t.value.cover.fields = f.filter((k) => k !== key);
}
const chromeParts = ["header", "footer"] as const;
</script>

<template>
  <div>
    <!-- ── Brand ── -->
    <template v-if="section === 'brand'">
      <ThemeGroup title="Identity" help="Shown on covers and in headers and footers.">
        <TextField v-model="t.identity.companyName" label="Company name" size="sm" />
        <ThemeAssetField v-model="t.identity.logo" kind="logo" label="Logo" help="SVG or a PNG at least 600 px wide." />
        <ThemeAssetField v-model="t.identity.logoInverse" kind="logo" label="Logo on dark backgrounds" help="Used on dark covers when you turn it on under Cover." dark />
        <Slider v-model="t.identity.logoHeight" label="Logo height" :min="4" :max="40" :step="0.5" :format="(v: number) => `${v} mm`" />
      </ThemeGroup>
    </template>

    <!-- ── Colours ── -->
    <template v-else-if="section === 'colors'">
      <ThemeGroup title="Brand colours">
        <div class="grid grid-cols-2 gap-3">
          <ColorField v-model="t.colors.primary" label="Primary" :swatches="swatches" />
          <ColorField v-model="t.colors.accent" label="Accent" :swatches="swatches" />
          <ColorField v-model="t.colors.secondary" label="Secondary" :swatches="swatches" />
          <ColorField v-model="t.colors.link" label="Links" :swatches="swatches" :against="seenWith(t, 'colors.link')" />
        </div>
      </ThemeGroup>
      <ThemeGroup title="Text and surfaces">
        <div class="grid grid-cols-2 gap-3">
          <ColorField v-model="t.colors.heading" label="Headings" :swatches="swatches" :against="seenWith(t, 'colors.heading')" />
          <ColorField v-model="t.colors.text" label="Body text" :swatches="swatches" :against="seenWith(t, 'colors.text')" />
          <ColorField v-model="t.colors.muted" label="Secondary text" :swatches="swatches" :against="seenWith(t, 'colors.muted')" />
          <ColorField v-model="t.colors.background" label="Page" :swatches="swatches" :against="seenWith(t, 'colors.background')" />
          <ColorField v-model="t.colors.surface" label="Tinted surfaces" :swatches="swatches" :against="seenWith(t, 'colors.surface')" />
          <ColorField v-model="t.colors.border" label="Rules and borders" :swatches="swatches" />
        </div>
      </ThemeGroup>
      <ThemeGroup title="Chart series" help="Charts and diagrams use these in order.">
        <div class="flex flex-col gap-2">
          <div v-for="(_, i) in t.colors.palette" :key="i" class="flex items-end gap-2">
            <span class="w-5 pb-2 text-xs tabular-nums text-faint">{{ i + 1 }}</span>
            <ColorField v-model="t.colors.palette[i]" :aria-label="`Series ${i + 1}`" :swatches="swatches" class="flex-1" />
            <Button size="sm" variant="ghost" square icon="x" :disabled="t.colors.palette.length <= 2" aria-label="Remove colour" @click="t.colors.palette.splice(i, 1)" />
          </div>
          <Button v-if="t.colors.palette.length < 10" size="xs" variant="ghost" icon="plus" class="self-start" @click="addPaletteColour">Add colour</Button>
        </div>
      </ThemeGroup>
    </template>

    <!-- ── Typography ── -->
    <template v-else-if="section === 'type'">
      <ThemeGroup title="Typefaces">
        <ThemeFontSelect v-model="t.fonts.heading" label="Headings" :custom="t.fonts.custom" />
        <ThemeFontSelect v-model="t.fonts.body" label="Body" :custom="t.fonts.custom" />
        <ThemeFontSelect v-model="t.fonts.mono" label="Code" :custom="t.fonts.custom" filter="mono" />
      </ThemeGroup>
      <ThemeGroup title="Your own fonts" help="Upload WOFF2, WOFF, TTF or OTF files, one per weight and style. They travel with the theme when you export it.">
        <ul v-if="t.fonts.custom.length" class="divide-y divide-line rounded-sm border border-line">
          <li v-for="(f, i) in t.fonts.custom" :key="`${f.assetId}-${i}`" class="flex items-center gap-2 px-3 py-2 text-sm">
            <span class="min-w-0 flex-1 truncate text-ink">{{ f.family }}</span>
            <span class="text-xs tabular-nums text-muted">{{ f.weight }}{{ f.style === "italic" ? " italic" : "" }}</span>
            <Button size="xs" variant="ghost" square icon="x" aria-label="Remove font" @click="t.fonts.custom.splice(i, 1)" />
          </li>
        </ul>
        <div class="grid grid-cols-[1fr_auto_auto] items-end gap-2">
          <TextField v-model="fontForm.family" label="Family" size="sm" placeholder="From the file name" />
          <Select v-model="fontForm.weight" label="Weight" :options="weights.concat([{ label: '100–900', value: '100 900' }])" size="sm" />
          <Select v-model="fontForm.style" label="Style" :options="[{ label: 'Normal', value: 'normal' }, { label: 'Italic', value: 'italic' }]" size="sm" />
        </div>
        <Button size="sm" variant="secondary" icon="upload" class="self-start" :loading="fontBusy" @click="fontInput?.click()">Upload font file</Button>
        <input ref="fontInput" type="file" accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf" class="hidden" @change="uploadFont" />
      </ThemeGroup>
      <ThemeGroup title="Body text">
        <div class="grid grid-cols-2 gap-3">
          <NumberField v-model="t.typography.baseSize" label="Size" unit="pt" :min="7" :max="16" :step="0.5" :precision="1" />
          <NumberField v-model="t.typography.paragraphSpacing" label="Paragraph spacing" unit="pt" :min="0" :max="36" :step="1" />
        </div>
        <Slider v-model="t.typography.lineHeight" label="Line height" :min="1" :max="2.2" :step="0.05" :format="(v: number) => v.toFixed(2)" />
        <Switch v-model="t.typography.justify" label="Justify paragraphs" />
        <Switch v-model="t.typography.hyphenate" label="Hyphenate" help="Uses the report's language." />
        <Switch v-model="t.typography.numberedHeadings" label="Number headings" help="1, 1.1, 1.1.1 …" />
      </ThemeGroup>
      <ThemeGroup title="Headings">
        <Segmented v-model="heading" size="xs" full aria-label="Heading level" :options="[{ label: 'Level 1', value: 'h1' }, { label: 'Level 2', value: 'h2' }, { label: 'Level 3', value: 'h3' }, { label: 'Level 4', value: 'h4' }]" />
        <div class="grid grid-cols-2 gap-3">
          <NumberField v-model="H.size" label="Size" unit="pt" :min="8" :max="72" :step="0.5" :precision="1" />
          <Select :model-value="String(H.weight)" label="Weight" :options="weights" size="sm" @update:model-value="(v?: string | null) => v && (H.weight = Number(v))" />
          <NumberField v-model="H.spaceBefore" label="Space above" unit="pt" :min="0" :max="72" />
          <NumberField v-model="H.spaceAfter" label="Space below" unit="pt" :min="0" :max="72" />
        </div>
        <Field label="Colour">
          <Segmented v-model="H.color" size="xs" full :options="[{ label: 'Heading', value: 'heading' }, { label: 'Primary', value: 'primary' }, { label: 'Accent', value: 'accent' }, { label: 'Text', value: 'text' }]" />
        </Field>
        <Field label="Case">
          <Segmented v-model="H.transform" size="xs" full :options="[{ label: 'As written', value: 'none' }, { label: 'Capitals', value: 'uppercase' }, { label: 'Small caps', value: 'smallcaps' }]" />
        </Field>
        <Field label="Typeface">
          <Segmented v-model="H.font" size="xs" full :options="[{ label: 'Heading font', value: 'heading' }, { label: 'Body font', value: 'body' }]" />
        </Field>
        <Slider v-model="H.letterSpacing" label="Letter spacing" :min="-0.05" :max="0.3" :step="0.005" :format="(v: number) => `${(v * 1000).toFixed(0)}`" />
      </ThemeGroup>
    </template>

    <!-- ── Page ── -->
    <template v-else-if="section === 'page'">
      <ThemeGroup title="Paper">
        <Field label="Size"><Segmented v-model="t.page.size" size="xs" full :options="[{ label: 'A4', value: 'A4' }, { label: 'A5', value: 'A5' }, { label: 'Letter', value: 'Letter' }]" /></Field>
        <Field label="Orientation"><Segmented v-model="t.page.orientation" size="xs" full :options="[{ label: 'Portrait', value: 'portrait' }, { label: 'Landscape', value: 'landscape' }]" /></Field>
      </ThemeGroup>
      <ThemeGroup title="Margins">
        <div class="grid grid-cols-2 gap-3">
          <NumberField v-model="t.page.margins.top" label="Top" unit="mm" :min="0" :max="80" />
          <NumberField v-model="t.page.margins.bottom" label="Bottom" unit="mm" :min="0" :max="80" />
          <NumberField v-model="t.page.margins.left" label="Inside / left" unit="mm" :min="0" :max="80" />
          <NumberField v-model="t.page.margins.right" label="Outside / right" unit="mm" :min="0" :max="80" />
        </div>
      </ThemeGroup>
      <ThemeGroup title="Flow and numbering">
        <Switch v-model="t.page.h1NewPage" label="Start main sections on a new page" />
        <Switch v-model="t.numbering.countCover" label="Count the cover as page 1" />
        <Switch v-model="t.numbering.chromeOnToc" label="Header and footer on the contents page" />
      </ThemeGroup>
    </template>

    <!-- ── Cover ── -->
    <template v-else-if="section === 'cover'">
      <ThemeGroup>
        <Switch v-model="t.cover.enabled" label="Cover page" size="md" />
      </ThemeGroup>
      <template v-if="t.cover.enabled">
        <ThemeGroup title="Layout">
          <div class="grid grid-cols-3 gap-2">
            <button
              v-for="l in COVER_LAYOUTS"
              :key="l"
              type="button"
              :title="COVER_LAYOUT_META[l].description"
              :class="['flex flex-col items-center gap-1.5 rounded-sm border p-2 transition-colors', t.cover.layout === l ? 'border-accent bg-accent/5' : 'border-line hover:border-line-strong']"
              @click="t.cover.layout = l"
            >
              <ThemeSwatch :primary="t.cover.accentColor" :layout="l" :size="30" />
              <span class="text-xs text-ink-2">{{ COVER_LAYOUT_META[l].label }}</span>
            </button>
          </div>
        </ThemeGroup>
        <ThemeGroup title="Colours">
          <div class="grid grid-cols-2 gap-3">
            <ColorField v-model="t.cover.background" label="Background" :swatches="swatches" :against="seenWith(t, 'cover.background')" />
            <ColorField v-model="t.cover.textColor" label="Text" :swatches="swatches" :against="seenWith(t, 'cover.textColor')" />
            <ColorField v-model="t.cover.accentColor" label="Band and accents" :swatches="swatches" :against="seenWith(t, 'cover.accentColor')" />
          </div>
        </ThemeGroup>
        <ThemeGroup title="Image">
          <ThemeAssetField v-model="t.cover.image" kind="image" label="Cover image" help="Fills the band, the image half or the whole page, depending on the layout." />
          <template v-if="t.cover.image">
            <Slider v-model="t.cover.imageOpacity" label="Image opacity" :min="0" :max="1" :step="0.05" :format="pct" />
            <Slider v-model="t.cover.overlay" label="Darken" :min="0" :max="0.9" :step="0.05" :format="pct" />
          </template>
        </ThemeGroup>
        <ThemeGroup title="Logo and title">
          <Select
            v-model="t.cover.logoPosition"
            label="Logo position"
            size="sm"
            :options="[
              { label: 'Top left', value: 'top-left' },
              { label: 'Top right', value: 'top-right' },
              { label: 'Bottom left', value: 'bottom-left' },
              { label: 'Bottom right', value: 'bottom-right' },
            ]"
          />
          <Switch v-model="t.cover.useInverseLogo" label="Use the logo for dark backgrounds" />
          <NumberField v-model="t.cover.titleSize" label="Title size" unit="pt" :min="16" :max="96" />
        </ThemeGroup>
        <ThemeGroup title="Details on the cover">
          <Switch v-model="t.cover.showSubtitle" label="Subtitle" />
          <Switch v-model="t.cover.showDate" label="Date" />
          <Switch v-model="t.cover.showVersion" label="Version" />
          <Switch v-model="t.cover.showCustomer" label="Prepared for" help="Only on reports for a customer" />
          <Switch v-model="t.cover.showAuthor" label="Prepared by" />
          <Switch v-model="t.cover.showReference" label="Reference" />
          <Switch v-model="t.cover.showLabel" label="Classification" />
          <template v-if="fields.length">
            <p class="pt-1 text-xs text-muted">Custom fields</p>
            <Checkbox v-for="f in fields" :key="f.key" :model-value="t.cover.fields.includes(f.key)" :label="f.label" @update:model-value="(v: boolean) => toggleCoverField(f.key, v)" />
          </template>
          <TextArea v-model="t.cover.footerText" label="Footnote" :rows="2" placeholder="e.g. Exempt from public disclosure, cf. section 13" />
        </ThemeGroup>
      </template>
    </template>

    <!-- ── Contents ── -->
    <template v-else-if="section === 'toc'">
      <ThemeGroup>
        <Switch v-model="t.toc.enabled" label="Table of contents" size="md" />
      </ThemeGroup>
      <ThemeGroup v-if="t.toc.enabled" title="Contents">
        <Field label="Levels"><Segmented :model-value="String(t.toc.depth)" size="xs" full :options="['1', '2', '3', '4'].map((v) => ({ label: v, value: v }))" @update:model-value="(v?: string) => v && (t.toc.depth = Number(v))" /></Field>
        <Field label="Leaders"><Segmented v-model="t.toc.leaders" size="xs" full :options="[{ label: 'Dots', value: 'dots' }, { label: 'Line', value: 'line' }, { label: 'None', value: 'none' }]" /></Field>
        <Switch v-model="t.toc.newPage" label="On its own page" />
      </ThemeGroup>
    </template>

    <!-- ── Header & footer ── -->
    <template v-else-if="section === 'chrome'">
      <ThemeGroup v-for="part in chromeParts" :key="part" :title="part === 'header' ? 'Header' : 'Footer'">
        <Switch v-model="t[part].enabled" :label="part === 'header' ? 'Show a header' : 'Show a footer'" />
        <template v-if="t[part].enabled">
          <ThemeSlotField v-model="t[part].left" label="Left" :field-keys="fields" />
          <ThemeSlotField v-model="t[part].center" label="Centre" :field-keys="fields" />
          <ThemeSlotField v-model="t[part].right" label="Right" :field-keys="fields" />
          <div class="grid grid-cols-2 gap-3">
            <NumberField v-model="t[part].fontSize" label="Size" unit="pt" :min="6" :max="14" :step="0.5" :precision="1" />
            <ColorField v-model="t[part].color" label="Colour" :swatches="swatches" :against="seenWith(t, `${part}.color`)" />
          </div>
          <Switch v-model="t[part].divider" label="Rule" />
          <Switch v-model="t[part].showLogo" label="Logo" />
        </template>
      </ThemeGroup>
    </template>

    <!-- ── Tables ── -->
    <template v-else-if="section === 'tables'">
      <ThemeGroup title="Style">
        <Segmented v-model="t.tables.style" size="xs" full aria-label="Table style" :options="[{ label: 'Lines', value: 'lines' }, { label: 'Grid', value: 'grid' }, { label: 'Minimal', value: 'minimal' }, { label: 'Striped', value: 'striped' }]" />
        <div class="grid grid-cols-2 gap-3">
          <ColorField v-model="t.tables.headerBackground" label="Header row" :swatches="swatches" :against="seenWith(t, 'tables.headerBackground')" />
          <ColorField v-model="t.tables.headerText" label="Header text" :swatches="swatches" :against="seenWith(t, 'tables.headerText')" />
          <ColorField v-model="t.tables.borderColor" label="Rules" :swatches="swatches" />
          <ColorField v-if="t.tables.style === 'striped'" v-model="t.tables.stripe" label="Stripes" :swatches="swatches" :against="seenWith(t, 'tables.stripe')" />
        </div>
        <Switch v-model="t.tables.headerUppercase" label="Header in capitals" />
      </ThemeGroup>
      <ThemeGroup title="Size">
        <div class="grid grid-cols-2 gap-3">
          <NumberField v-model="t.tables.fontSize" label="Text" unit="pt" :min="6" :max="14" :step="0.5" :precision="1" />
          <NumberField v-model="t.tables.cellPadding" label="Cell padding" unit="mm" :min="0" :max="8" :step="0.5" :precision="1" />
        </div>
      </ThemeGroup>
    </template>

    <!-- ── Severity ── -->
    <template v-else-if="section === 'severity'">
      <ThemeGroup title="Severity colours" help="Used for ratings in finding headers, the findings overview, charts and the risk matrix. Keep critical and high clearly apart, also in print.">
        <div class="flex flex-col gap-2">
          <ColorField v-for="s in SEVERITIES" :key="s" v-model="t.severity[s]" :label="SEVERITY_META[s].label" :swatches="[...swatches, { label: 'Standard', colors: [DEFAULT_THEME_TOKENS.severity[s]] }]" />
        </div>
        <Button size="xs" variant="ghost" icon="undo-2" class="self-start" :disabled="severityDefaults" @click="resetSeverity">Use the standard colours</Button>
      </ThemeGroup>
      <ThemeGroup title="How ratings look" help="In tables and finding headers.">
        <Segmented
          v-model="t.severity.style"
          size="xs"
          full
          aria-label="How ratings look"
          :options="[
            { label: 'Tinted', value: 'tinted' },
            { label: 'Solid', value: 'solid' },
            { label: 'Text', value: 'text' },
          ]"
        />
        <div class="flex flex-wrap gap-1.5 rounded-sm border border-line bg-white p-3" aria-hidden="true">
          <span
            v-for="s in SEVERITIES"
            :key="s"
            class="inline-flex items-center gap-1.5 rounded-[3px] px-1.5 py-0.5 text-xs font-semibold"
            :style="
              t.severity.style === 'solid'
                ? { background: t.severity[s], color: '#fff' }
                : t.severity.style === 'tinted'
                  ? { background: `color-mix(in srgb, ${t.severity[s]} 15%, transparent)`, color: `color-mix(in srgb, ${t.severity[s]} 72%, #000)` }
                  : { color: `color-mix(in srgb, ${t.severity[s]} 80%, #000)`, padding: '0' }
            "
          >
            <span v-if="t.severity.style === 'text'" class="inline-block size-2 rounded-[1px]" :style="{ background: t.severity[s] }" />
            {{ SEVERITY_META[s].label }}
          </span>
        </div>
      </ThemeGroup>
    </template>

    <!-- ── Callouts & figures ── -->
    <template v-else-if="section === 'components'">
      <ThemeGroup title="Callouts">
        <Segmented v-model="t.components.calloutStyle" size="xs" full aria-label="Callout style" :options="[{ label: 'Side bar', value: 'bar' }, { label: 'Tinted', value: 'tinted' }, { label: 'Outline', value: 'outline' }]" />
        <div class="grid grid-cols-2 gap-3">
          <ColorField v-model="t.components.info" label="Information" :swatches="swatches" />
          <ColorField v-model="t.components.success" label="Positive" :swatches="swatches" />
          <ColorField v-model="t.components.warning" label="Caution" :swatches="swatches" />
          <ColorField v-model="t.components.danger" label="Critical" :swatches="swatches" />
        </div>
        <Slider v-model="t.components.radius" label="Corner radius" :min="0" :max="16" :step="1" :format="(v: number) => `${v} px`" />
      </ThemeGroup>
      <ThemeGroup title="Figures and tables">
        <Field label="Caption alignment"><Segmented v-model="t.components.captionAlign" size="xs" full :options="[{ label: 'Left', value: 'left' }, { label: 'Centred', value: 'center' }]" /></Field>
        <Switch v-model="t.components.captionNumbering" label="Number captions" help="Figure 1, Table 1 …" />
      </ThemeGroup>
    </template>

    <!-- ── Watermark ── -->
    <template v-else-if="section === 'watermark'">
      <ThemeGroup>
        <Switch v-model="t.watermark.enabled" label="Watermark" size="md" />
      </ThemeGroup>
      <ThemeGroup v-if="t.watermark.enabled" title="Watermark">
        <Field label="When"><Segmented v-model="t.watermark.mode" size="xs" full :options="[{ label: 'Until delivered', value: 'drafts' }, { label: 'Always', value: 'always' }]" /></Field>
        <TextField v-model="t.watermark.text" label="Text" size="sm" :help="t.watermark.mode === 'drafts' ? 'Shown on every page until the report is delivered.' : 'Shown on every page, delivered or not.'" />
        <ColorField v-model="t.watermark.color" label="Colour" :swatches="swatches" />
        <Slider v-model="t.watermark.opacity" label="Strength" :min="0.02" :max="0.5" :step="0.01" :format="pct" />
        <Slider v-model="t.watermark.angle" label="Angle" :min="-90" :max="90" :step="1" :format="(v: number) => `${v}°`" />
      </ThemeGroup>
    </template>

    <!-- ── Fields on findings ── -->
    <ThemeFindingFields v-else-if="section === 'findings'" v-model="t" />

    <!-- ── Classification labels ── -->
    <template v-else-if="section === 'labels'">
      <ThemeGroup title="Classification labels" help="The engagement lead picks one per engagement. It shows on the report cover and wherever {label} is used. Internal, Confidential and Strictly confidential follow the language of the report, until you change the name. The AI assistant can be blocked for chosen labels.">
        <div v-for="(l, i) in t.labels" :key="i" class="flex flex-col gap-2 rounded-sm border border-line p-3">
          <div class="flex items-center justify-between gap-2">
            <span class="rounded-[3px] px-1.5 py-0.5 text-xs font-medium" :style="{ background: l.background, color: l.color }">{{ l.name || "Label" }}</span>
            <Button size="xs" variant="ghost" square icon="x" aria-label="Remove label" @click="t.labels.splice(i, 1)" />
          </div>
          <div class="grid grid-cols-2 gap-2">
            <TextField v-model="l.name" label="Name" size="sm" />
            <TextField :model-value="l.key" label="Key" size="sm" input-class="font-mono text-xs" @update:model-value="(v: string | number | null) => (l.key = slug(String(v ?? '')))" />
            <ColorField v-model="l.background" label="Background" :swatches="swatches" :against="{ is: 'text', color: l.color, label: 'the text of the label' }" />
            <ColorField v-model="l.color" label="Text" :swatches="swatches" :against="{ is: 'background', color: l.background, label: 'its background' }" />
          </div>
        </div>
        <Button v-if="t.labels.length < 12" size="xs" variant="ghost" icon="plus" class="self-start" @click="addLabel">Add label</Button>
      </ThemeGroup>
    </template>
  </div>
</template>
