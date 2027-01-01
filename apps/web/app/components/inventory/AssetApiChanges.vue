<script setup lang="ts">
import { Badge, Button, Dialog, LoadingText, Select } from "@flawtrail/ui";
import type { apiChanges } from "../../../server/utils/inventory/api-documents";

const props = defineProps<{ url: string; apiId: string; name: string; version: string; options: { label: string; value: string }[] }>();
const open = defineModel<boolean>("open", { required: true });
type Diff = Awaited<ReturnType<typeof apiChanges>>;
const index = props.options.findIndex(v => v.value === props.version);
const from = ref(props.options[index + 1]?.value ?? props.version);
const to = ref(props.options[index + 1] ? props.version : props.options[index - 1]!.value);
const tones = { added: "success", removed: "danger", changed: "warning" } as const;
const kind = ref<keyof typeof tones>();
const diff = shallowRef<Diff>();
const failed = ref(false);
let request = 0;

function swap() {
  [from.value, to.value] = [to.value, from.value];
}
async function load(page = 1) {
  const id = ++request;
  diff.value = undefined;
  failed.value = false;
  try {
    const result = await api<Diff>(props.url, { query: {
      part: "diff", apiId: props.apiId, from: from.value, to: to.value, kind: kind.value, page,
    }, quiet: true });
    if (id === request) diff.value = result;
  } catch {
    if (id === request) failed.value = true;
  }
}
watch([from, to], () => { kind.value = undefined; });
watch([from, to, kind], () => load(), { immediate: true });
</script>

<template>
  <Dialog v-model:open="open" size="lg" :title="$t('inventory.apiFiles.compare')" :description="name">
    <div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-1.5 sm:gap-3">
      <Select v-model="from" :label="$t('inventory.routes.from')" :options="options" />
      <Button icon="arrow-left-right" square variant="ghost" :aria-label="$t('inventory.routes.swap')" @click="swap" />
      <Select v-model="to" :label="$t('inventory.routes.to')" :options="options" />
    </div>
    <div class="mt-4" aria-live="polite">
      <p v-if="failed" role="alert" class="text-sm text-danger">{{ $t("inventory.routes.diffError") }} <Button size="sm" variant="ghost" @click="load()">{{ $t("inventory.routes.again") }}</Button></p>
      <LoadingText v-else-if="!diff">{{ $t("app.filter.loading") }}</LoadingText>
      <template v-else>
        <div class="mb-3 flex flex-wrap items-center gap-2">
          <button v-for="(count, label) in diff.counts" :key="label" type="button" :aria-pressed="kind === label" class="cursor-pointer rounded-md hover:bg-hover aria-pressed:ring-2 aria-pressed:ring-accent" @click="kind = kind === label ? undefined : label">
            <Badge :tone="tones[label]">{{ count }} {{ $t(`inventory.routes.diff.${label}`) }}</Badge>
          </button>
          <Button v-if="kind" variant="ghost" size="xs" @click="kind = undefined">{{ $t("inventory.apiFiles.all") }}</Button>
        </div>
        <ol v-if="diff.total" class="sk-scroll max-h-[45dvh] divide-y divide-line overflow-auto rounded-xl border border-line">
          <li v-for="c in diff.changes" :key="c.method + ' ' + c.path" class="flex items-start gap-2 px-3 py-3 sm:gap-3">
            <span class="w-14 shrink-0 rounded bg-sunken py-0.5 text-center font-mono text-xs font-semibold text-ink-2">{{ c.method }}</span>
            <div class="min-w-0 flex-1">
              <code class="text-[0.8125rem] font-medium text-ink [overflow-wrap:anywhere]">{{ c.path }}</code>
              <p v-if="c.indirect" class="text-xs text-muted">{{ $t("inventory.apiFiles.indirect") }}</p>
            </div>
            <Badge :tone="tones[c.kind]">{{ $t(`inventory.routes.diff.${c.kind}`) }}</Badge>
          </li>
        </ol>
        <p v-else class="rounded-lg bg-sunken p-4 text-sm text-muted">{{ kind ? $t("inventory.apiFiles.empty") : $t("inventory.apiFiles.unchanged") }}</p>
        <InventoryPager :page="diff.page" :per="diff.per" :total="diff.total" @change="load" />
        <p v-if="diff.sections.length" class="mt-3 text-xs text-muted">{{ $t("inventory.apiFiles.sections") }} · <code>{{ diff.sections.join(", ") }}</code></p>
      </template>
    </div>
    <p class="mt-3 text-xs leading-relaxed text-muted">{{ $t("inventory.apiFiles.note") }}</p>
  </Dialog>
</template>
