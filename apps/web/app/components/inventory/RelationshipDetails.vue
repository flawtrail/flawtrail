<script setup lang="ts">
import { Button, Icon, TextArea, LoadingText, toast } from "@flawtrail/ui";
import type { RelationshipPage } from "../../../server/utils/inventory/relationships";

const props = defineProps<{ asset: { id: string; name: string }; id: string; edit: boolean; inside: boolean }>();
const emit = defineEmits<{ changed: [id: string] }>();
const item = shallowRef<RelationshipPage["items"][number]>();
const mode = ref<"edit" | "end" | "view">("view");
const note = ref("");
const busy = ref(false);
const failed = ref(false);
const url = computed(() => `/api/inventory/assets/${props.asset.id}/relationships`);
async function load() {
  const id = props.id;
  item.value = undefined;
  failed.value = false;
  mode.value = "view";
  try {
    const result = await api<RelationshipPage>(url.value, { query: { relationshipId: id }, quiet: true });
    if (id === props.id) item.value = result.items[0];
  } catch { if (id === props.id) failed.value = true; }
}
watch(() => props.id, load);
onMounted(load);
const pair = computed(() => {
  const link = item.value;
  if (!link) return [];
  return link.outgoing ? [props.asset, link.asset] : [link.asset, props.asset];
});
function revealHistory(event: Event) {
  const panel = event.currentTarget as HTMLDetailsElement;
  if (panel.open) panel.scrollIntoView({ block: "nearest" });
}
async function submit(action: "add" | "end" | "edit") {
  const row = item.value;
  if (!row || busy.value) return;
  busy.value = true;
  try {
    const body = action === "add" ? { action, from: row.fromId, to: row.toId, kind: row.kind, note: row.note }
      : { action, relationshipId: row.id, version: row.version, note: note.value };
    await api(url.value, { method: "POST", body });
    toast.success($t(`inventory.dependencies.link_${action}`));
    if (action === "edit") await load();
    emit("changed", row.id);
  } catch (e) {
    if ((e as { status?: number }).status === 409) await load();
  } finally { busy.value = false; }
}
</script>

<template>
  <div class="grid min-w-0 gap-4 text-sm">
    <Button v-if="failed" icon="refresh-cw" @click="load">{{ $t("inventory.graph.retry") }}</Button>
    <LoadingText v-else-if="!item" />
    <template v-else>
      <div class="diagram grid justify-items-center rounded-lg border border-line px-2 py-4">
        <template v-for="(end, index) in pair" :key="end.id">
          <div v-if="index" class="flex flex-col items-center text-xs text-accent-text">
            <span class="h-3 w-px bg-accent" />{{ $t(`inventory.graph.edge.${item.kind}`) }}<Icon name="arrow-down" :size="16" />
          </div>
          <div :class="['max-w-full rounded-lg border px-4 py-2 text-center font-semibold shadow-sm [overflow-wrap:anywhere]', end.id === asset.id ? 'border-accent bg-accent-soft text-accent-text' : 'border-line bg-panel']">{{ end.name }}</div>
        </template>
      </div>
      <dl class="divide-y divide-line text-[13px]">
        <div v-if="inside"><dt>{{ $t("inventory.dependencies.source") }}</dt><dd>{{ [relationshipSource(item.source), item.sourceName].filter(Boolean).join(" · ") }}</dd></div>
        <div v-if="item.history[0]?.action === 'add' && item.history[0].by"><dt>{{ $t("inventory.dependencies.by") }}</dt><dd>{{ item.history[0].by }}</dd></div>
        <div><dt>{{ $t("inventory.dependencies.since") }}</dt><dd>{{ fullDate(item.firstSeenAt) }}</dd></div>
        <div v-if="item.endedAt"><dt>{{ $t("inventory.dependencies.ended") }}</dt><dd>{{ fullDate(item.endedAt) }}</dd></div>
      </dl>
      <template v-if="mode === 'view'">
        <div v-if="item.note"><strong class="block text-xs text-muted">{{ $t("inventory.dependencies.noteLabel") }}</strong><p class="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{{ item.note }}</p></div>
        <Button icon="external-link" @click="navigateTo('/inventory/' + item.asset.id + '?tab=dependencies')">{{ $t("inventory.dependencies.open", { name: item.asset.name }) }}</Button>
        <div v-if="edit" class="flex flex-wrap gap-1.5">
          <Button v-if="item.endedAt" icon="rotate-ccw" :loading="busy" @click="submit('add')">{{ $t("inventory.dependencies.restore") }}</Button>
          <template v-else>
            <Button size="sm" icon="pencil-line" variant="ghost" @click="note = item.note; mode = 'edit'">{{ $t("inventory.dependencies.edit") }}</Button>
            <Button size="sm" icon="link-2-off" variant="ghost" class="text-danger" @click="mode = 'end'">{{ $t("inventory.dependencies.end") }}</Button>
          </template>
        </div>
      </template>
      <template v-else>
        <TextArea v-if="mode === 'edit'" v-model="note" :rows="3" :label="$t('inventory.dependencies.note')" maxlength="1000" />
        <p v-else class="text-sm">{{ $t("inventory.dependencies.confirm") }}</p>
        <div class="flex flex-wrap justify-end gap-1">
          <Button :disabled="busy" variant="ghost" @click="mode = 'view'">{{ $t("inventory.dependencies.cancel") }}</Button>
          <Button :variant="mode === 'end' ? 'danger' : 'primary'" :loading="busy" :disabled="note.length > 1000" @click="submit(mode)">{{ $t(mode === "end" ? "inventory.dependencies.end" : "inventory.dependencies.save") }}</Button>
        </div>
      </template>
      <details v-if="inside" class="border-t border-line" @toggle="revealHistory">
        <summary class="cursor-pointer py-3 font-medium">{{ $t("inventory.dependencies.history") }}</summary>
        <ol class="sk-scroll max-h-64 space-y-3 overflow-auto">
          <li v-for="e in [...item.history].reverse()" :key="e.at" class="border-l-2 border-line pl-3 text-[13px]">
            <strong>{{ $t(`inventory.dependencies.link_${e.action}`) }}</strong>
            <p class="text-xs text-muted">{{ [e.by, fullDate(e.at)].filter(Boolean).join(" · ") }}</p>
            <p v-if="e.note && e.action !== 'end'" class="mt-1 [overflow-wrap:anywhere]">{{ e.note }}</p>
          </li>
          <li v-if="!item.history.length" class="text-muted">{{ $t("inventory.graph.seen") }} · {{ fullDate(item.lastSeenAt) }}</li>
        </ol>
      </details>
    </template>
  </div>
</template>

<style scoped>
.diagram { background: radial-gradient(var(--sk-line) 0.9px, transparent 1px) 0 0 / 16px 16px, var(--sk-bg); }
dl > div { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 7px 0; }
dt { color: var(--sk-muted); flex-shrink: 0; }
dd { overflow-wrap: anywhere; text-align: right; }
</style>
