<script setup lang="ts">
import { CVSS_METRICS, buildCvssVector, cvssVersionOf, parseCvssVector, scoreCvss, type CvssVersion } from "@flawtrail/core";
import { Button, Dialog, Segmented, TextField } from "@flawtrail/ui";

// The CVSS base score, metric by metric (3.1 or 4.0). The score updates as
// you choose; pasting a vector fills the metrics in.

const props = defineProps<{ vector: string }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ save: [vector: string] }>();

const version = ref<CvssVersion>("3.1");
const values = ref<Record<string, string>>({});
const pasted = ref("");
const pasteError = ref("");

function load(vector: string) {
  const v = cvssVersionOf(vector);
  version.value = v ?? "4.0";
  values.value = v ? parseCvssVector(vector) : {};
  pasted.value = "";
  pasteError.value = "";
}
watch(open, (o) => o && load(props.vector), { immediate: true });

const metrics = computed(() => CVSS_METRICS[version.value]);
const groups = computed(() => {
  const out: { name: string; metrics: typeof metrics.value }[] = [];
  for (const m of metrics.value) {
    const g = out.find((x) => x.name === m.group);
    if (g) g.metrics.push(m);
    else out.push({ name: m.group, metrics: [m] });
  }
  return out;
});
const vector = computed(() => buildCvssVector(version.value, values.value));
const result = computed(() => scoreCvss(vector.value));
const missing = computed(() => metrics.value.filter((m) => !m.options.some((o) => o.value === values.value[m.key])).length);

function setVersion(v: CvssVersion) {
  // Keep what carries over (attack vector, complexity, privileges …).
  const keep: Record<string, string> = {};
  for (const m of CVSS_METRICS[v]) if (m.options.some((o) => o.value === values.value[m.key])) keep[m.key] = values.value[m.key]!;
  version.value = v;
  values.value = keep;
}
function applyPasted() {
  const s = pasted.value.trim();
  if (!s) return;
  const v = cvssVersionOf(s);
  if (!v) {
    pasteError.value = "Start the vector with CVSS:3.1/ or CVSS:4.0/.";
    return;
  }
  version.value = v;
  values.value = parseCvssVector(s);
  pasteError.value = scoreCvss(s) ? "" : "Some base metrics are missing or invalid. Choose them below.";
  pasted.value = "";
}
function save() {
  if (!result.value) return;
  emit("save", result.value.vector);
  open.value = false;
}
function clear() {
  emit("save", "");
  open.value = false;
}
</script>

<template>
  <Dialog v-model:open="open" size="lg" title="CVSS base score" description="Choose how the vulnerability can be exploited and what it affects. You can still set a different severity.">
    <div class="flex flex-col gap-5">
      <div class="flex flex-wrap items-center gap-4">
        <Segmented :model-value="version" size="xs" aria-label="CVSS version" :options="[{ label: 'CVSS 4.0', value: '4.0' }, { label: 'CVSS 3.1', value: '3.1' }]" @update:model-value="(v) => v && setVersion(v as CvssVersion)" />
        <div class="ml-auto flex items-baseline gap-2" aria-live="polite">
          <template v-if="result">
            <span :class="['font-mono text-2xl font-semibold tabular-nums', SEV_TEXT[result.severity]]">{{ result.score.toFixed(1) }}</span>
            <SeverityBadge :severity="result.severity" />
          </template>
          <span v-else class="text-sm text-muted">{{ missing }} of {{ metrics.length }} metrics left</span>
        </div>
      </div>

      <div v-for="g in groups" :key="g.name" class="flex flex-col gap-2">
        <h3 class="text-xs font-medium text-muted">{{ g.name }}</h3>
        <div v-for="m in g.metrics" :key="m.key" class="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[9.375rem_1fr]">
          <span class="text-sm text-ink-2">{{ m.label }} <span class="font-mono text-2xs text-faint">{{ m.key }}</span></span>
          <Segmented
            :model-value="values[m.key]"
            :aria-label="m.label"
            size="xs"
            :options="m.options.map((o) => ({ label: o.label, value: o.value, title: o.help }))"
            @update:model-value="(v) => v && (values = { ...values, [m.key]: v })"
          />
        </div>
      </div>

      <div class="flex flex-col gap-1.5 border-t border-line pt-4">
        <div class="flex items-center gap-2">
          <span class="text-xs text-muted">Vector</span>
          <code class="min-w-0 flex-1 truncate font-mono text-xs text-ink-2">{{ vector }}</code>
        </div>
        <form class="flex gap-2" @submit.prevent="applyPasted">
          <TextField v-model="pasted" aria-label="CVSS vector" placeholder="Paste a vector, for example CVSS:3.1/AV:N/AC:L/…" class="flex-1" input-class="font-mono text-xs" :error="pasteError" />
          <Button type="submit" size="sm" :disabled="!pasted.trim()">Use</Button>
        </form>
      </div>
    </div>
    <template #footer>
      <Button v-if="props.vector" variant="ghost" class="mr-auto" @click="clear">Remove the score</Button>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" :disabled="!result" @click="save">Save score</Button>
    </template>
  </Dialog>
</template>
