<script setup lang="ts">
import { SAMPLE_SIZES, sampleMetaOf, sampleReportWith, type SampleSize, type ThemeTokens } from "@flawtrail/core";
import { createRenderContext } from "@flawtrail/renderer";
import { ComponentPropsForm } from "@flawtrail/editor";
import type { MenuEntry } from "@flawtrail/ui";

// A component beside the list: how it looks in a theme, with which data, and
// what somebody needs to know to use it. One that a theme draws its own way
// can be compared with the built-in one.
const props = defineProps<{
  entry: LibraryEntry;
  /** The theme it is shown in; null while that is on its way. */
  tokens: ThemeTokens | null;
  /** The themes to choose between, for what every theme can show. */
  themes: { id: string; name: string }[];
  menu?: MenuEntry[];
  /** What most people come for, as buttons under it. */
  actions?: { label: string; icon: string; to?: string; onSelect?: () => void }[];
  /** The sheet it is in says the name already. */
  inSheet?: boolean;
  /** Only how it looks, beside its code. */
  bare?: boolean;
}>();
const themeId = defineModel<string>("theme", { required: true });

const { data: ws } = useWorkspace();
const plain = ref(false);
const size = ref("5");
const report = computed(() => sampleReportWith(Number(size.value) as SampleSize));
const values = ref<Record<string, unknown>>({});
const trying = ref(false);
watch(
  () => props.entry.key,
  () => {
    plain.value = false;
    values.value = {};
  },
);

const fields = computed(() => (ws.value?.fields ?? []).filter((f) => f.entity === "engagement"));
const registry = useComponentRegistry(() => props.tokens, () => (plain.value ? [props.entry.tag] : []));
const ctx = computed(
  () =>
    props.tokens &&
    createRenderContext({
      tokens: props.tokens,
      meta: { ...sampleMetaOf(report.value), fields: sampleFieldValues(fields.value) },
      report: report.value,
      fieldDefs: fields.value,
      components: registry.value,
      mode: "preview",
    }),
);
const tag = computed(() => `<${props.entry.tag} />`);
const source = computed(() => {
  if (props.entry.theme) return props.entry.theme.name;
  if (props.entry.own) return props.entry.own.plugin ?? $t("library.components.organisation");
  return $t("library.components.builtin");
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <div v-if="!bare" class="flex items-start gap-3">
      <ComponentIcon v-if="!inSheet" :name="entry.icon" :quiet="entry.source === 'builtin'" />
      <div class="min-w-0 flex-1">
        <h2 v-if="!inSheet" class="text-base font-semibold text-ink [overflow-wrap:anywhere]">{{ entry.label }}</h2>
        <p class="text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">
          {{ entry.kind === "override" ? $t("library.components.overrides", { name: entry.label }) : entry.description || $t("library.components.noDescription") }}
        </p>
      </div>
      <Menu :items="menu ?? []" placement="bottom-end">
        <Button size="sm" variant="ghost" square icon="ellipsis" class="-mr-1" :aria-label="$t('library.components.more', { name: entry.label })" />
      </Menu>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <Segmented
        v-if="entry.kind === 'override'"
        :model-value="plain ? 'builtin' : 'theme'"
        size="xs"
        :aria-label="$t('library.components.preview')"
        :options="[
          { label: $t('library.components.inTheme'), value: 'theme' },
          { label: $t('library.components.builtin'), value: 'builtin' },
        ]"
        @update:model-value="(v) => (plain = v === 'builtin')"
      />
      <Select v-else-if="!entry.theme" v-model="themeId" size="xs" class="min-w-0 max-w-56 flex-1" :options="themes.map((t) => ({ label: t.name, value: t.id }))" :aria-label="$t('library.components.theme')" />
      <Select
        v-model="size"
        size="xs"
        class="ml-auto w-36"
        :options="SAMPLE_SIZES.map((n) => ({ label: n ? $t('library.components.findings', { count: n }) : $t('library.components.noFindings'), value: String(n) }))"
        :aria-label="$t('library.components.sample')"
      />
    </div>

    <ComponentPaper v-if="ctx" :ctx="ctx" :name="entry.tag" :label="entry.label" :inline="entry.inline" :values="values" :class="!bare && 'max-h-[60vh] overflow-y-auto'" tabindex="0" role="group" :aria-label="$t('library.components.preview')" />
    <div v-else class="h-40 rounded-xl border border-line bg-sunken" aria-hidden="true" />

    <section v-if="entry.args.length" class="rounded-xl border border-line">
      <h3>
        <button type="button" class="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-ink hover:bg-hover" :aria-expanded="trying" @click="trying = !trying">
          {{ $t("library.components.properties") }}
          <Icon :name="trying ? 'chevron-up' : 'chevron-down'" :size="14" class="ml-auto text-muted" />
        </button>
      </h3>
      <div v-if="trying" class="border-t border-line p-3">
        <p class="mb-3 text-xs leading-relaxed text-muted">{{ $t("library.components.propertiesAbout") }}</p>
        <ComponentPropsForm :args="entry.args" :props="values" :field-defs="fields" @update="(v) => (values = v)" />
      </div>
    </section>

    <section v-if="!bare">
      <h3 class="mb-1 text-sm font-semibold text-ink">{{ $t("library.components.details") }}</h3>
      <dl class="divide-y divide-line text-sm [&>div]:flex [&>div]:min-h-10 [&>div]:items-center [&>div]:gap-3 [&_dd]:min-w-0 [&_dd]:flex-1 [&_dd]:text-ink [&_dt]:w-24 [&_dt]:shrink-0 [&_dt]:text-muted">
        <div>
          <dt>{{ $t("library.components.source") }}</dt>
          <dd class="[overflow-wrap:anywhere]">
            {{ source }}
            <Badge v-if="entry.theme && !entry.theme.published" tone="muted" class="ml-1">{{ $t("library.components.notPublished") }}</Badge>
          </dd>
        </div>
        <div>
          <dt>{{ $t("library.components.placement") }}</dt>
          <dd>{{ $t(entry.kind === "override" ? "library.components.kind.override" : entry.inline ? "library.components.placedInline" : "library.components.placedBlock") }}</dd>
        </div>
        <div>
          <dt>{{ $t("library.components.tag") }}</dt>
          <dd class="flex items-center gap-2">
            <code class="min-w-0 rounded bg-sunken px-1.5 py-0.5 font-mono text-xs text-ink-2 [overflow-wrap:anywhere]">{{ tag }}</code>
            <Button size="sm" variant="ghost" square icon="copy" class="-mr-1 ml-auto" :aria-label="$t('library.components.copyTag')" @click="copyText(tag)" />
          </dd>
        </div>
        <div v-if="entry.own">
          <dt>{{ $t("library.components.used") }}</dt>
          <dd>{{ entry.own.usedIn ? $t("library.components.places", { count: entry.own.usedIn }) : $t("library.components.unused") }}</dd>
        </div>
      </dl>
    </section>

    <div v-if="actions?.length" class="flex flex-wrap gap-2 [&>*]:flex-1">
      <template v-for="a in actions" :key="a.label">
        <LinkButton v-if="a.to" :to="a.to" variant="secondary" :icon="a.icon">{{ a.label }}</LinkButton>
        <Button v-else variant="secondary" :icon="a.icon" @click="a.onSelect?.()">{{ a.label }}</Button>
      </template>
    </div>
  </div>
</template>
