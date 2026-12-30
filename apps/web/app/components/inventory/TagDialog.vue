<script setup lang="ts">
import { Button, Dialog, TextField, toast } from "@flawtrail/ui";

// Tags on many assets at once. Before anything is saved it says how many of them change.
const props = defineProps<{ target: object; count: number; /** The tags that are used here most. */ usual: string[] }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [] }>();
const add = ref("");
const remove = ref("");
const busy = ref(false);
const listOf = (s: string) => [...new Set(s.split(",").map((t) => t.trim()).filter(Boolean))];
const body = computed(() => ({ target: props.target, add: listOf(add.value), remove: listOf(remove.value) }));
const any = computed(() => !!(body.value.add.length || body.value.remove.length));
type Said = { add: { tag: string; count: number }[]; remove: { tag: string; count: number }[]; changes: number; stays: number };
const said = ref<Said | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
let asked = 0;
watch(open, (on) => on && ([add.value, remove.value, said.value] = ["", "", null]));
watch(body, () => {
  clearTimeout(timer);
  const mine = ++asked;
  if (!any.value || !open.value) return void (said.value = null);
  timer = setTimeout(async () => {
    const r = await api<Said>("/api/inventory/tags", { method: "POST", body: { ...body.value, preview: true }, quiet: true }).catch(() => null);
    if (mine === asked) said.value = r;
  }, 250);
});
const has = (t: string) => body.value.add.some((x) => x.toLowerCase() === t.toLowerCase());
const flip = (t: string) => (add.value = (has(t) ? body.value.add.filter((x) => x.toLowerCase() !== t.toLowerCase()) : [...body.value.add, t]).join(", "));
async function save() {
  if (!any.value) return;
  busy.value = true;
  try {
    const r = await api<Said>("/api/inventory/tags", { method: "POST", body: body.value });
    toast.success($t("inventory.tags.done", { count: r.changes }));
    open.value = false;
    emit("saved");
  } catch {
    // Said already.
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="$t('inventory.tags.title', { count })">
    <form id="tag-form" class="flex flex-col gap-4" @submit.prevent="save">
      <div>
        <TextField v-model="add" :label="$t('inventory.tags.add')" :placeholder="$t('inventory.tags.placeholder')" :help="$t('inventory.form.commas')" autofocus />
        <div v-if="usual.length" class="mt-2 flex flex-wrap gap-1.5">
          <button v-for="t in usual" :key="t" type="button" :aria-pressed="has(t)" :class="['rounded-xs border px-2 py-1 text-xs', has(t) ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-ink-2 hover:bg-hover']" @click="flip(t)">{{ t }}</button>
        </div>
      </div>
      <TextField v-model="remove" :label="$t('inventory.tags.remove')" />
      <ul class="min-h-[2.75rem] text-sm text-ink-2" aria-live="polite">
        <template v-if="said">
          <li v-for="t in said.add.filter((x) => x.count)" :key="`+${t.tag}`">{{ $t("inventory.tags.willAdd", { count: t.count, tag: t.tag }) }}</li>
          <li v-for="t in said.remove.filter((x) => x.count)" :key="`-${t.tag}`">{{ $t("inventory.tags.willRemove", { count: t.count, tag: t.tag }) }}</li>
          <li v-if="said.stays" class="text-muted">{{ $t("inventory.tags.stays", { count: said.stays }) }}</li>
        </template>
      </ul>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" type="submit" form="tag-form" :loading="busy" :disabled="!any || said?.changes === 0">{{ $t("inventory.tags.save") }}</Button>
    </template>
  </Dialog>
</template>
