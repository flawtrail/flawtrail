<script setup lang="ts">
import { MAX_ASKED_FIELDS, type AskedField, type ThemeTokens } from "@flawtrail/core";
import { Button, Icon, Menu, type MenuEntry } from "@flawtrail/ui";

// What the theme wants testers to fill in on every finding, such as the floor
// in a test of a building. The built-in layouts print it with the finding's
// other facts; a theme with a finding.vue of its own says where.

const t = defineModel<ThemeTokens>({ required: true });
const { data: ws } = useWorkspace();
const fields = computed(() => t.value.findingFields);
const taken = computed(() => fields.value.map((f) => f.key));
const full = computed(() => fields.value.length >= MAX_ASKED_FIELDS);

const open = ref(false);
const editing = ref<number | null>(null);
function edit(i: number | null) {
  editing.value = i;
  open.value = true;
}
function save(f: AskedField) {
  if (editing.value === null) t.value.findingFields.push(f);
  else t.value.findingFields[editing.value] = f;
  open.value = false;
}
function remove() {
  t.value.findingFields.splice(editing.value!, 1);
  open.value = false;
}
function move(i: number, by: -1 | 1) {
  const [f] = t.value.findingFields.splice(i, 1);
  t.value.findingFields.splice(i + by, 0, f!);
}

// The organisation's own fields are on every finding already. Asking for one puts it in the report too.
const own = computed(() => (ws.value?.fields ?? []).filter((f) => f.entity === "finding"));
const isOwn = (f: AskedField) => own.value.some((o) => o.key === f.key);
const add = computed<MenuEntry[]>(() => {
  const mine = own.value.filter((f) => !taken.value.includes(f.key));
  if (!mine.length) return [];
  return [
    { label: "New field", icon: "plus", onSelect: () => edit(null) },
    { group: "Your own fields" },
    ...mine.map(({ key, label, type, options, required, help }) => ({ label, icon: "list", onSelect: () => void t.value.findingFields.push({ key, label, type, options: [...options], required, help }) })),
  ];
});

/** Fields that the theme's own finding.vue leaves out. */
const unprinted = computed(() => {
  const templates = t.value.code?.templates;
  if (!templates?.finding) return [];
  const all = Object.values(templates).join("\n");
  return /\.asked\b/.test(all) ? [] : fields.value.filter((f) => !new RegExp(`\\bfields(\\.|\\[['"])${f.key}\\b`).test(all));
});
const about = (f: AskedField) => [FIELD_TYPE_LABEL[f.type], f.required && "required", isOwn(f) && "one of your own fields"].filter(Boolean).join(", ");
</script>

<template>
  <ThemeGroup title="Asked for on every finding" help="Testers fill these in beside the severity and the other facts, in every engagement whose report has this theme. The report prints them with the finding.">
    <ul v-if="fields.length" class="divide-y divide-line rounded-sm border border-line">
      <li v-for="(f, i) in fields" :key="f.key" class="flex items-center gap-0.5 pr-1.5">
        <button type="button" class="min-w-0 flex-1 rounded-sm px-3 py-2 text-left hover:bg-hover" :aria-label="`Change ${f.label}`" @click="edit(i)">
          <span class="block text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ f.label }}</span>
          <span class="block text-xs text-muted">{{ about(f) }}</span>
        </button>
        <Button size="xs" variant="ghost" square icon="arrow-up" :aria-label="`Move ${f.label} up`" :disabled="i === 0" @click="move(i, -1)" />
        <Button size="xs" variant="ghost" square icon="arrow-down" :aria-label="`Move ${f.label} down`" :disabled="i === fields.length - 1" @click="move(i, 1)" />
      </li>
    </ul>
    <p v-else class="text-sm text-muted">Nothing yet. A test of a building could ask for the floor, and a phishing test for the department.</p>
    <Menu v-if="add.length && !full" :items="add" placement="bottom-start" width="w-60">
      <Button size="sm" variant="secondary" icon="plus" class="self-start">Add field</Button>
    </Menu>
    <Button v-else-if="!full" size="sm" variant="secondary" icon="plus" class="self-start" @click="edit(null)">Add field</Button>

    <div v-if="unprinted.length" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-xs text-warning">
      <Icon name="triangle-alert" :size="14" class="mt-0.5 shrink-0" />
      <p class="min-w-0 [overflow-wrap:anywhere]">
        This theme's finding.vue doesn't print {{ unprinted.map((f) => f.label).join(", ") }} yet. Put
        <code class="font-mono">{{ `\{\{ finding.fields.${unprinted[0]!.key} \}\}` }}</code> where it belongs, or loop over <code class="font-mono">finding.asked</code> for all of them.
      </p>
    </div>

    <FieldFormDialog
      v-model:open="open"
      :title="editing === null ? 'New field on findings' : 'Edit field'"
      :field="editing === null ? null : (fields[editing] ?? null)"
      :taken="taken"
      key-help="A template reads it as finding.fields.key. It can't change later."
      required-help="A finding can't go to QA until it's filled in."
      @save="save"
      @remove="remove"
    />
  </ThemeGroup>
</template>
