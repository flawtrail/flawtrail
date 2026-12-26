<script setup lang="ts">
import { CHROME_TOKENS } from "@flawtrail/core";

// One header/footer position: free text with {tokens}. The menu inserts a
// token where the caret is.
defineProps<{ label: string; fieldKeys?: { key: string; label: string }[] }>();
const model = defineModel<string>({ default: "" });
const field = ref<{ $el?: HTMLElement } | null>(null);

function insert(token: string) {
  const el = (field.value?.$el as HTMLElement | undefined)?.querySelector("input");
  const v = model.value ?? "";
  const at = el?.selectionStart ?? v.length;
  const end = el?.selectionEnd ?? at;
  const pad = at > 0 && !/\s$/.test(v.slice(0, at)) ? " " : "";
  model.value = v.slice(0, at) + pad + token + v.slice(end);
  nextTick(() => {
    el?.focus();
    const p = at + pad.length + token.length;
    el?.setSelectionRange(p, p);
  });
}
</script>

<template>
  <div class="flex items-end gap-1">
    <TextField ref="field" v-model="model" :label="label" size="sm" class="min-w-0 flex-1" input-class="font-mono text-xs" />
    <Menu
      :items="[
        ...CHROME_TOKENS.filter((t) => t.token !== '{field:key}').map((t) => ({ label: t.token, description: t.description, onSelect: () => insert(t.token) })),
        ...(fieldKeys?.length ? [{ group: 'Custom fields' }, ...fieldKeys.map((f) => ({ label: `{field:${f.key}}`, description: f.label, onSelect: () => insert(`{field:${f.key}}`) }))] : []),
      ]"
      placement="bottom-end"
      width="w-64"
    >
      <Button size="sm" variant="ghost" square icon="braces" aria-label="Insert a value" />
    </Menu>
  </div>
</template>
