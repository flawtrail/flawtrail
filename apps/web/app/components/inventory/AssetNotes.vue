<script setup lang="ts">
import { Button, EmptyState, Select, TextArea, toast } from "@flawtrail/ui";

// What the team wrote about an asset, or about one service on it. People at the customer don't see any of it.
const props = defineProps<{ asset: AssetDetail }>();
const emit = defineEmits<{ changed: [] }>();
const writing = defineModel<boolean>("writing", { default: false });
type Note = AssetDetail["notes"][number];
const editing = ref<string | null>(null);
const text = ref("");
const about = ref("");
const busy = ref(false);
const services = computed(() => [{ value: "", label: $t("inventory.notes.whole") }, ...props.asset.services.map((s) => ({ value: s.id, label: [`${s.port}/${s.transport}`, serviceName(s.name)].filter(Boolean).join(" ") }))]);
const port = (id: string | null) => { const s = props.asset.services.find((x) => x.id === id); return s ? `${s.port}/${s.transport}` : ""; };
function start(n?: Note) {
  editing.value = n?.id ?? null;
  text.value = n?.text ?? "";
  about.value = n?.serviceId ?? "";
  writing.value = true;
}
watch(writing, (on) => !on && ((editing.value = null), (text.value = ""), (about.value = "")));
async function save() {
  if (!text.value.trim()) return;
  busy.value = true;
  try {
    await api(editing.value ? `/api/inventory/notes/${editing.value}` : `/api/inventory/assets/${props.asset.id}/notes`, { method: editing.value ? "PUT" : "POST", body: { text: text.value, serviceId: about.value || null } });
    writing.value = false;
    toast.success($t("inventory.notes.saved"));
    emit("changed");
  } catch {
    // Said already, and what they wrote is still there.
  } finally {
    busy.value = false;
  }
}
async function remove(n: Note) {
  await api(`/api/inventory/notes/${n.id}`, { method: "DELETE" });
  toast.success($t("inventory.notes.deleted"));
  emit("changed");
}
</script>

<template>
  <div class="flex max-w-3xl flex-col gap-4">
    <form v-if="writing" class="sk-card flex flex-col gap-3 p-4" @submit.prevent="save">
      <TextArea v-model="text" :label="$t('inventory.notes.text')" :rows="4" :maxlength="10000" autofocus />
      <div class="flex flex-wrap items-end justify-between gap-3">
        <Select v-if="services.length > 1" v-model="about" :label="$t('inventory.notes.about')" :options="services" class="w-56" />
        <div class="ml-auto flex gap-2"><Button variant="ghost" @click="writing = false">{{ $t("app.common.cancel") }}</Button><Button type="submit" variant="primary" :loading="busy" :disabled="!text.trim()">{{ $t("inventory.notes.save") }}</Button></div>
      </div>
    </form>
    <div v-else-if="asset.may.edit && asset.notes.length"><Button size="sm" icon="plus" @click="start()">{{ $t("inventory.notes.add") }}</Button></div>
    <EmptyState v-if="!asset.notes.length && !writing" icon="message-square" :title="$t('inventory.notes.none')" :description="$t('inventory.notes.noneHelp')"><Button v-if="asset.may.edit" icon="plus" @click="start()">{{ $t("inventory.notes.add") }}</Button></EmptyState>
    <ul v-else-if="asset.notes.length" class="sk-card divide-y divide-line">
      <li v-for="n in asset.notes" :key="n.id" class="px-4 py-3 text-sm">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <PersonCard v-if="n.author" :person="n.author" :size="18" />
          <time :datetime="n.createdAt" :title="fullDate(n.createdAt)">{{ timeAgo(n.createdAt) }}</time>
          <span v-if="n.updatedAt > n.createdAt">{{ $t("inventory.notes.changed") }}</span>
          <span v-if="port(n.serviceId)" class="font-mono">{{ port(n.serviceId) }}</span>
          <span v-if="asset.may.edit && (n.mine || asset.may.review)" class="ml-auto flex gap-1"><Button v-if="n.mine" size="xs" variant="ghost" @click="start(n)">{{ $t("inventory.asset.edit") }}</Button><Button size="xs" variant="ghost" @click="remove(n)">{{ $t("inventory.notes.delete") }}</Button></span>
        </div>
        <p class="mt-1.5 whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{{ n.text }}</p>
      </li>
    </ul>
  </div>
</template>
