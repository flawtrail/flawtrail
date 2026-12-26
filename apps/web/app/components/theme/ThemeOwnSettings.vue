<script setup lang="ts">
import { CORNERS, SIDES, THEME_TOKEN_FIELDS, readToken, settingValue, writeToken, type AssetRef, type ThemeOwnField, type ThemeOwnGroup, type ThemeSettingField, type ThemeTokens } from "@flawtrail/core";

// Controls for the groups a theme's own settings.json declares. A field is
// either a built-in theme value (stored where the built-in designer stores
// it) or one of the theme's own.
const props = defineProps<{ groups: ThemeOwnGroup[]; fields: { key: string; label: string }[] }>();
const t = defineModel<ThemeTokens>({ required: true });

const describe = (f: ThemeSettingField) => ("token" in f ? { ...THEME_TOKEN_FIELDS[f.token]!, ...(f.label && { label: f.label }), ...(f.help && { help: f.help }) } : f);
const id = (f: ThemeSettingField) => ("token" in f ? f.token : f.key);

function get(f: ThemeSettingField): unknown {
  if ("token" in f) return readToken(t.value, f.token);
  const v = settingValue(f, t.value.settings);
  return f.type === "image" ? (v ? { assetId: String(v) } : null) : v;
}
function set(f: ThemeSettingField, v: unknown) {
  if ("token" in f) return writeToken(t.value, f.token, v);
  if (f.type === "image") {
    const ref = v as AssetRef;
    if (ref) t.value.settings[f.key] = ref.assetId;
    else delete t.value.settings[f.key];
  } else t.value.settings[f.key] = v as string | number | boolean;
}
const text = (f: ThemeSettingField) => String(get(f) ?? "");

function toggleSide(f: ThemeSettingField, side: string, on: boolean) {
  const now = text(f).split(",").filter(Boolean);
  set(f, SIDES.filter((s) => (s === side ? on : now.includes(s))).join(","));
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace("-", " ");
const corners = CORNERS.map((c) => ({ label: cap(c), value: c as string }));

const swatches = computed(() => [...new Set([t.value.colors.primary, t.value.colors.secondary, t.value.colors.accent, t.value.colors.heading, t.value.colors.text, "#ffffff", ...t.value.colors.palette])]);
const own = (g: ThemeOwnGroup) => g.fields.filter((f): f is ThemeOwnField => "key" in f);
const changed = (g: ThemeOwnGroup) => own(g).some((f) => f.key in t.value.settings);
function reset(g: ThemeOwnGroup) {
  for (const f of own(g)) delete t.value.settings[f.key];
}
</script>

<template>
  <div>
    <ThemeGroup v-for="g in props.groups" :key="g.title" :title="g.title" :help="g.description">
      <template v-for="f in g.fields" :key="id(f)">
        <template v-for="d in [describe(f)]" :key="d.type">
          <ColorField v-if="d.type === 'color'" :model-value="text(f)" :label="d.label" :help="d.help" :swatches="swatches" @update:model-value="(v) => set(f, v)" />
          <ThemeFontSelect v-else-if="d.type === 'font'" :model-value="text(f)" :label="d.label" :custom="t.fonts.custom" :filter="id(f) === 'fonts.mono' ? 'mono' : undefined" @update:model-value="(v) => set(f, v)" />
          <NumberField v-else-if="d.type === 'number'" :model-value="Number(get(f))" :label="d.label" :help="d.help" :min="d.min" :max="d.max" :step="d.step" :unit="d.unit" @update:model-value="(v) => v !== null && set(f, v)" />
          <Switch v-else-if="d.type === 'boolean'" :model-value="get(f) === true" :label="d.label" :help="d.help" @update:model-value="(v) => set(f, v)" />
          <Select v-else-if="d.type === 'select'" :model-value="text(f)" :label="d.label" :help="d.help" :options="d.options ?? []" size="sm" @update:model-value="(v) => v !== null && v !== undefined && set(f, v)" />
          <Select v-else-if="d.type === 'corner'" :model-value="text(f)" :label="d.label" :help="d.help" :options="corners" size="sm" @update:model-value="(v) => v && set(f, v)" />
          <Field v-else-if="d.type === 'sides'" :label="d.label" :help="d.help">
            <div class="grid grid-cols-2 gap-2" role="group" :aria-label="d.label">
              <Checkbox v-for="s in SIDES" :key="s" :label="cap(s)" :model-value="text(f).split(',').includes(s)" @update:model-value="(v) => toggleSide(f, s, v)" />
            </div>
          </Field>
          <ThemeAssetField v-else-if="d.type === 'image'" :model-value="(get(f) as AssetRef)" :kind="id(f).startsWith('identity.') ? 'logo' : 'image'" :label="d.label" :help="d.help" :dark="id(f) === 'identity.logoInverse'" @update:model-value="(v) => set(f, v ?? null)" />
          <TextArea v-else-if="d.type === 'textarea'" :model-value="text(f)" :label="d.label" :help="d.help" :rows="4" @update:model-value="(v) => set(f, String(v ?? ''))" />
          <ThemeSlotField v-else-if="/^(header|footer)\./.test(id(f))" :model-value="text(f)" :label="d.label" :field-keys="fields" @update:model-value="(v) => set(f, v ?? '')" />
          <TextField v-else :model-value="text(f)" :label="d.label" :help="d.help" size="sm" @update:model-value="(v) => set(f, String(v ?? ''))" />
        </template>
      </template>
      <Button v-if="changed(g)" size="xs" variant="ghost" icon="undo-2" class="self-start" @click="reset(g)">Reset to the theme's defaults</Button>
    </ThemeGroup>
  </div>
</template>
