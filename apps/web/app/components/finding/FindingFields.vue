<script setup lang="ts">
import { asPrinted, type FindingField } from "@flawtrail/core";
import { DatePicker, Select, Switch } from "@flawtrail/ui";

// The facts that come on top of the built-in ones: the organisation's own
// fields, and what the theme of the report asks for.

const props = defineProps<{ defs: FindingField[]; values: Record<string, unknown>; editable: boolean }>();
const emit = defineEmits<{ change: [key: string, value: unknown] }>();

const has = (d: FindingField) => props.values[d.key] !== undefined && props.values[d.key] !== null && props.values[d.key] !== "";
const text = (d: FindingField) => (has(d) ? String(props.values[d.key]) : "");
const shown = (d: FindingField) => asPrinted(d, props.values[d.key], "en")?.text ?? "";
const set = (d: FindingField, value: unknown) => emit("change", d.key, value === "" ? null : value);
function typed(d: FindingField, e: Event) {
  const v = (e.target as HTMLInputElement).value;
  set(d, d.type === "number" && v !== "" ? Number(v) : v.trim());
}
const YES_NO = [{ value: "true", label: "Yes" }, { value: "false", label: "No" }];
</script>

<template>
  <dl class="flex flex-col gap-0.5">
    <div v-for="d in defs" :key="d.key" :data-field="d.key" class="sk-fact">
      <dt class="[overflow-wrap:anywhere]" :title="(!editable && d.help) || undefined">{{ d.label }}</dt>
      <dd>
        <template v-if="editable">
          <!-- Off could be no, or not looked at: one that has to be answered asks. -->
          <Select v-if="d.type === 'boolean' && d.required" :model-value="text(d) || null" :aria-label="d.label" :options="YES_NO" variant="quiet" class="-mx-2 [&_[data-part=trigger]]:h-(--fact-row)" placeholder="Choose" @update:model-value="(v) => set(d, v === 'true')" />
          <Switch v-else-if="d.type === 'boolean'" class="min-h-(--fact-row)" :aria-label="d.label" :model-value="values[d.key] === true" @update:model-value="(v) => set(d, v)" />
          <Select v-else-if="d.type === 'select'" :model-value="text(d) || null" :aria-label="d.label" :options="d.options.map((o) => ({ value: o, label: o }))" variant="quiet" class="-mx-2 [&_[data-part=trigger]]:h-(--fact-row)" placeholder="Choose" @update:model-value="(v) => set(d, v ?? '')" />
          <DatePicker v-else-if="d.type === 'date'" :model-value="text(d)" :aria-label="d.label" variant="quiet" class="-mx-2 [&_[data-part=trigger]]:h-(--fact-row)" placeholder="Not set" @update:model-value="set(d, $event ?? '')" />
          <input
            v-else
            :type="d.type === 'number' ? 'number' : d.type === 'url' ? 'url' : 'text'"
            :step="d.type === 'number' ? 'any' : undefined"
            :value="text(d)"
            :aria-label="d.label"
            placeholder="Not set"
            class="-mx-1.5 h-(--fact-row) w-[calc(100%+0.75rem)] rounded-md bg-transparent px-1.5 text-sm text-ink-2 outline-none placeholder:text-muted hover:bg-hover focus:bg-panel focus:ring-1 focus:ring-line-strong"
            @change="typed(d, $event)"
          />
          <p v-if="d.help || (d.required && !has(d))" class="mb-1.5 text-xs text-muted [overflow-wrap:anywhere]">
            <span v-if="d.required && !has(d)" class="text-warning">Required before QA. </span>{{ d.help }}
          </p>
        </template>
        <p v-else class="sk-fact-text text-sm max-lg:[overflow-wrap:anywhere] lg:truncate" :class="has(d) ? 'text-ink-2' : 'text-faint'" :title="shown(d) || undefined">
          <a v-if="d.type === 'url' && has(d)" :href="shown(d)" target="_blank" rel="noopener noreferrer" class="text-accent hover:underline">{{ shown(d) }}</a>
          <template v-else>{{ shown(d) || "Not set" }}</template>
        </p>
      </dd>
    </div>
  </dl>
</template>
