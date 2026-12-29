<script setup lang="ts">
import { computed } from "vue";
import { readColor, type RowColumn } from "@flawtrail/core";
import { ColorPicker, DatePicker, Icon, Tooltip } from "@flawtrail/ui";

// Edits a list of rows (chart data, scope rows, timelines …) as a compact
// grid. Pasting tab-separated text from a spreadsheet fills rows.

const props = defineProps<{ columns: RowColumn[]; label?: string }>();
const model = defineModel<Record<string, unknown>[]>({ default: () => [] });

const cols = computed(() => props.columns.length ? props.columns : [{ key: "value", label: "Value", kind: "text" as const }]);
const template = computed(() => cols.value.map((c) => `minmax(0, ${c.width ?? 1}fr)`).join(" ") + " 3.25rem");

function update(i: number, key: string, raw: string, kind: string) {
  const rows = model.value.map((r) => ({ ...r }));
  const v = kind === "number" ? (raw.trim() === "" ? null : Number(raw.replace(/\s/g, "").replace(",", "."))) : raw;
  rows[i] = { ...rows[i], [key]: kind === "number" && Number.isNaN(v) ? raw : v };
  model.value = rows;
}

function add() {
  const blank = Object.fromEntries(cols.value.map((c) => [c.key, c.kind === "number" ? null : ""]));
  model.value = [...model.value, blank];
}

function remove(i: number) {
  model.value = model.value.filter((_, j) => j !== i);
}

function move(i: number, d: -1 | 1) {
  const j = i + d;
  if (j < 0 || j >= model.value.length) return;
  const rows = [...model.value];
  [rows[i], rows[j]] = [rows[j]!, rows[i]!];
  model.value = rows;
}

function onPaste(e: ClipboardEvent, i: number, ci: number) {
  const text = e.clipboardData?.getData("text/plain") ?? "";
  if (!text.includes("\t") && !text.includes("\n")) return;
  e.preventDefault();
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim().length);
  const rows = model.value.map((r) => ({ ...r }));
  lines.forEach((line, li) => {
    const cells = line.split("\t");
    const target = i + li;
    const row: Record<string, unknown> = rows[target] ? { ...rows[target] } : {};
    cells.forEach((cell, k) => {
      const col = cols.value[ci + k];
      if (!col) return;
      const n = Number(cell.replace(/\s/g, "").replace(",", "."));
      row[col.key] = col.kind === "number" && cell.trim() !== "" && !Number.isNaN(n) ? n : col.kind === "color" ? (readColor(cell) ?? "") : cell.trim();
    });
    rows[target] = row;
  });
  model.value = rows;
}

function display(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}
</script>

<template>
  <div class="sk-rows">
    <div class="sk-rows-head" :style="{ gridTemplateColumns: template }">
      <span v-for="c in cols" :key="c.key" class="truncate">{{ c.label }}</span>
      <span />
    </div>
    <div v-for="(row, i) in model" :key="i" class="sk-rows-row group" :style="{ gridTemplateColumns: template }">
      <template v-for="(c, ci) in cols" :key="c.key">
        <select
          v-if="c.kind === 'select'"
          class="sk-rows-cell"
          :value="display(row[c.key])"
          :aria-label="`${c.label}, row ${i + 1}`"
          @change="update(i, c.key, ($event.target as HTMLSelectElement).value, 'select')"
        >
          <option v-for="o in c.options ?? []" :key="String(o.value)" :value="String(o.value)">{{ o.label }}</option>
        </select>
        <DatePicker v-else-if="c.kind === 'date'" :model-value="display(row[c.key])" :aria-label="`${c.label}, row ${i + 1}`"
          @update:model-value="update(i, c.key, $event ?? '', c.kind)" @paste="onPaste($event, i, ci)" />
        <ColorPicker v-else-if="c.kind === 'color'" :model-value="display(row[c.key])" :label="`${c.label}, row ${i + 1}`" @update:model-value="update(i, c.key, $event, c.kind)">
          <button type="button" class="sk-rows-cell flex items-center gap-1.5" @paste="onPaste($event, i, ci)">
            <span :class="['size-4 shrink-0 rounded-xs ring-1 ring-ink/15 ring-inset', !readColor(display(row[c.key])) && 'sk-no-color']" :style="{ background: readColor(display(row[c.key])) ?? undefined }" />
            <span class="truncate">{{ display(row[c.key]) || "None" }}</span>
          </button>
        </ColorPicker>
        <input
          v-else
          class="sk-rows-cell"
          :class="{ 'text-right tabular-nums': c.kind === 'number' }"
          :inputmode="c.kind === 'number' ? 'decimal' : undefined"
          :value="display(row[c.key])"
          :aria-label="`${c.label}, row ${i + 1}`"
          @change="update(i, c.key, ($event.target as HTMLInputElement).value, c.kind)"
          @paste="onPaste($event, i, ci)"
        />
      </template>
      <span class="sk-rows-actions">
        <button type="button" :disabled="i === 0" :aria-label="`Move row ${i + 1} up`" @click="move(i, -1)"><Icon name="chevron-up" :size="13" /></button>
        <button type="button" :aria-label="`Remove row ${i + 1}`" @click="remove(i)"><Icon name="x" :size="13" /></button>
      </span>
    </div>
    <div class="sk-rows-foot">
      <button type="button" class="sk-rows-add" @click="add"><Icon name="plus" :size="13" /> Add row</button>
      <Tooltip content="Copy cells in a spreadsheet and paste them into any cell here">
        <span class="sk-rows-hint"><Icon name="clipboard-paste" :size="12" /> Paste from a spreadsheet</span>
      </Tooltip>
    </div>
  </div>
</template>
