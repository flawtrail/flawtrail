<script setup lang="ts">
import { fileSize } from "@flawtrail/core";
import { Button, Checkbox, ErrorText, Icon, LoadingText, Notice, Select, TextField } from "@flawtrail/ui";

// One file on its way into the inventory: what it is, how it is read, what it would do, and in the end what it did.
const props = defineProps<{ file: ImportFile; formats: ImportFormat[]; current: boolean; customer: string }>();
const emit = defineEmits<{ remove: []; format: [string]; again: [] }>();

const format = computed(() => props.formats.find((f) => f.id === props.file.format));
const choices = computed(() => props.formats.map((f) => ({ value: f.id, label: f.label, description: f.accepts || $t(`inventory.import.formats.${f.id as "nmap"}`), ...(f.id.startsWith("plugin:") && { group: $t("inventory.import.fromPlugins") }) })));
const state = computed(() => props.file.result ?? props.file.preview);
const done = computed(() => props.file.result?.state === "done");
const locked = computed(() => props.file.doing !== null || !!props.file.result);
const asksPorts = computed({ get: () => props.file.scanned !== null, set: (v) => (props.file.scanned = v ? "" : null) });
const COUNTS = ["created", "enriched", "unchanged", "review", "rejected"] as const;
const share = computed(() => (state.value?.total ? Math.round((state.value.done / state.value.total) * 100) : 0));
const heading = useId();
</script>

<template>
  <section class="sk-card" :aria-labelledby="heading">
    <header class="flex items-start gap-3 px-4 py-3">
      <Icon :name="done ? 'file-check-2' : 'file-text'" :size="18" :class="['mt-0.5 shrink-0', done ? 'text-success' : 'text-muted']" />
      <div class="min-w-0 flex-1">
        <h2 :id="heading" class="text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ file.name }}</h2>
        <p class="text-xs text-muted">{{ fileSize(file.size) }}<template v-if="format">, {{ format.label }}</template></p>
      </div>
      <Button v-if="!file.result && file.doing !== 'import'" size="xs" variant="ghost" square icon="x" :aria-label="$t('inventory.import.remove', { name: file.name })" @click="emit('remove')" />
    </header>

    <div v-if="file.doing !== 'send' && !file.result" class="grid gap-x-6 gap-y-4 border-t border-line px-4 py-4 sm:grid-cols-2">
      <Select :model-value="file.format || null" :label="$t('inventory.import.format')" :options="choices" :placeholder="$t('inventory.import.chooseFormat')" :disabled="locked" :help="file.found && file.found === file.format ? $t('inventory.import.recognised') : undefined" @update:model-value="(v) => v && emit('format', v)" />
      <div class="flex flex-col gap-3 sm:pt-6">
        <Checkbox v-model="file.review" :disabled="locked" :label="$t('inventory.import.review')" :help="$t(format?.strays ? 'inventory.import.reviewStrays' : 'inventory.import.reviewHelp')" />
        <Checkbox v-if="format?.asksPorts" v-model="asksPorts" :disabled="locked" :label="$t('inventory.import.scanned')" :help="$t('inventory.import.scannedHelp')" />
        <TextField v-if="file.scanned !== null" v-model="file.scanned" :disabled="locked" :label="$t('inventory.import.scannedPorts')" placeholder="1-1000,8080" :maxlength="2000" class="pl-6.5" />
      </div>
    </div>

    <LoadingText v-if="file.doing === 'send'" class="border-t border-line px-4 py-3">{{ $t("inventory.import.sending") }}</LoadingText>
    <div v-else-if="file.doing" class="border-t border-line px-4 py-3">
      <LoadingText><span class="tabular-nums">{{ $t(file.doing === "import" ? "inventory.import.importing" : "inventory.import.looking") }}<template v-if="state?.total">{{ $t("inventory.import.far", { done: formatNumber(state.done), total: formatNumber(state.total) }) }}</template></span></LoadingText>
      <div v-if="state?.total" class="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken" role="progressbar" :aria-valuenow="share" aria-valuemin="0" aria-valuemax="100" :aria-label="file.name"><div class="h-full rounded-full bg-accent transition-[width]" :style="{ width: `${share}%` }" /></div>
      <p v-if="file.doing === 'import' && state?.job" class="mt-2 text-xs text-muted">{{ $t("inventory.import.leave") }}</p>
    </div>
    <ErrorText v-if="file.problem" class="border-t border-line px-4 py-3">{{ file.problem }}</ErrorText>

    <div v-if="state?.state === 'done' && (file.result || current) && !file.doing" class="border-t border-line" aria-live="polite">
      <div v-if="state.again" class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm text-ink-2">
        <p class="flex min-w-0 items-start gap-2"><Icon name="info" :size="15" class="mt-0.5 shrink-0 text-muted" /><span>{{ $t("inventory.import.again", { when: fullDate(state.again.at) }) }}</span></p>
        <Button v-if="!file.result" size="xs" @click="emit('again')">{{ $t("inventory.import.lookAnyway") }}</Button>
      </div>
      <template v-else>
        <dl v-if="state.counts" class="grid grid-cols-2 gap-x-6 gap-y-3 px-4 py-3 text-sm sm:grid-cols-5">
          <div v-for="c in COUNTS" :key="c"><dt class="text-xs text-muted">{{ $t(`inventory.import.counts.${c}`) }}</dt><dd class="text-lg font-semibold text-ink tabular-nums">{{ formatNumber(state.counts[c]) }}</dd></div>
        </dl>
        <p v-else class="px-4 py-3 text-sm text-ink-2">{{ $t("inventory.import.hidden", { count: state.total }) }}<template v-if="state.refused">{{ ` ${$t("inventory.import.refused", { count: state.refused })}` }}</template></p>
        <div v-if="state.about || state.notes.length || state.warnings.length" class="space-y-2 px-4 pb-3">
          <Notice v-if="state.about && !file.result">{{ $t("inventory.import.otherCustomer", { name: state.about, customer }) }}</Notice>
          <p v-for="n in state.notes" :key="n.what" class="flex items-start gap-2 text-sm text-ink-2"><Icon name="info" :size="15" class="mt-0.5 shrink-0 text-muted" /><span class="min-w-0 [overflow-wrap:anywhere]">{{ $t(`inventory.import.notes.${n.what}`, { count: n.count, detail: n.detail ?? "" }) }}</span></p>
          <p v-for="(w, i) in state.warnings.slice(0, 20)" :key="i" class="flex items-start gap-2 text-sm text-ink-2"><Icon name="info" :size="15" class="mt-0.5 shrink-0 text-muted" /><span class="min-w-0 [overflow-wrap:anywhere]">{{ w }}</span></p>
        </div>
        <ImportRows v-if="state.total" :state="state" />
      </template>
      <p v-if="file.result && state.runId" class="border-t border-line px-4 py-3 text-sm"><NuxtLink :to="`/inventory/sources?run=${state.runId}`" class="sk-link font-medium">{{ $t("inventory.import.openRun") }}</NuxtLink></p>
    </div>
  </section>
</template>
