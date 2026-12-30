<script setup lang="ts">
import { Button, Icon, Menu, Sheet, TextField, toast, type MenuEntry } from "@flawtrail/ui";
import { NuxtLink } from "#components";

// Everything that the team took over from the inventory about one target: from whom, when, and who approved it. What
// the inventory says now is beside it until somebody takes it or keeps what is here.
const props = defineProps<{ engagementId: string; about: string; target: string; fields: ScopeKept[]; write: ScopeInventory["write"]; canChange: boolean; customer: string | null; /** The systems this target can be, and the one it is. Null when it can't be changed here. */ systems: { id: string; name: string }[] | null; systemId: string | null; /** Its notes can be written here. */ notes: boolean; /** How many other targets have news. */ next: number }>();
const emit = defineEmits<{ close: []; changed: []; system: [id: string]; note: [text: string]; next: [] }>();
const open = ref(true);
watch(open, (o) => !o && emit("close"));

const busy = ref("");
async function send(key: string, method: "POST" | "PATCH", body: Record<string, unknown>, said: string) {
  if (busy.value) return;
  busy.value = key;
  try {
    await api(`/api/engagements/${props.engagementId}/inventory`, { method, body });
    toast.success(said);
    editing.value = null;
  } catch {
    // Said already.
  } finally {
    emit("changed");
    busy.value = "";
  }
}
const use = (f: ScopeKept) => send(`use ${f.field}`, "POST", { targets: [{ target: props.target, assetId: f.taken!.assetId, fields: [{ field: f.field, stamp: f.news!.stamp }] }] }, $t("inventory.scope.updated"));
const keep = (f: ScopeKept) => send(`keep ${f.field}`, "PATCH", { do: "decline", target: props.target, fields: [{ field: f.field, stamp: f.news!.stamp }] }, $t("inventory.scope.kept"));
const news = computed(() => props.fields.filter((f) => f.news));
/** What stands here can come from two assets, and each answers for its own. */
const useAll = () => send("all", "POST", { targets: [...new Set(news.value.map((f) => f.taken!.assetId))].map((assetId) => ({ target: props.target, assetId, fields: news.value.filter((f) => f.taken!.assetId === assetId).map((f) => ({ field: f.field, stamp: f.news!.stamp })) })) }, $t("inventory.scope.updated"));

// ── What is different for this engagement ──
const editing = ref<string | null>(null);
const value = ref<unknown>(null);
const PLAIN = ["hostname", "tags"];
const inputOf = (field: string) => props.write.find((w) => w.key === field);
const canWrite = (field: string) => props.canChange && (PLAIN.includes(field) || !!inputOf(field));
function edit(f: ScopeKept) {
  editing.value = f.field;
  value.value = f.who ?? (f.field === "tags" ? f.text : f.value);
}
function save(f: ScopeKept) {
  const def = inputOf(f.field);
  const v = f.field === "tags" ? String(value.value ?? "").split(",").map((t) => t.trim()).filter(Boolean) : def ? fieldSent(def, value.value) : value.value;
  return send(`write ${f.field}`, "PATCH", { do: "write", target: props.target, field: f.field, value: v }, $t("inventory.scope.saved"));
}
const menu = (f: ScopeKept): MenuEntry[] => [
  ...(canWrite(f.field) ? [{ label: $t("inventory.scope.write"), icon: "pencil-line", onSelect: () => edit(f) }] : []),
  ...(f.written && f.taken ? [{ label: $t("inventory.scope.back"), icon: "rotate-ccw", onSelect: () => void send(`write ${f.field}`, "PATCH", { do: "write", target: props.target, field: f.field, value: null }, $t("inventory.scope.saved")) }] : []),
  ...(props.notes ? [{ label: $t("inventory.scope.addNote"), icon: "notebook-pen", onSelect: () => note([f]) }] : []),
  { separator: true as const },
  { label: $t("inventory.scope.remove"), icon: "trash-2", danger: true, onSelect: () => void send(`remove ${f.field}`, "PATCH", { do: "remove", target: props.target, field: f.field }, $t("inventory.scope.removed")) },
];
const inLine = (f: ScopeKept) => `${scopeFieldName(f.field, f.label)}: ${scopeText(f)}`;
const note = (list: ScopeKept[]) => emit("note", `${list.map(inLine).join(". ")}.`);
/** Its page there, for those who see it. */
const asset = computed(() => props.fields.find((f) => f.taken?.assetId)?.taken?.assetId ?? null);
const linkable = (f: ScopeKept) => f.field === "system" && props.canChange && f.value !== props.systemId && !!props.systems?.some((s) => s.id === f.value);
</script>

<template>
  <Sheet v-model:open="open" :title="$t('inventory.scope.sheet')" width-class="w-[min(96vw,30rem)]">
    <div class="flex flex-col gap-4 px-4 pb-6 pt-1 sm:px-5">
      <p class="font-mono text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ about }}</p>
      <div v-if="news.length > 1 && canChange" class="flex flex-wrap items-center justify-between gap-2 rounded-md bg-info/10 px-3 py-2 text-sm text-ink">
        {{ $t("inventory.scope.newsHere", { count: news.length }) }}<Button variant="secondary" size="xs" :loading="busy === 'all'" @click="useAll">{{ $t("inventory.scope.useAll") }}</Button>
      </div>
      <ul class="flex flex-col divide-y divide-line">
        <li v-for="f in fields" :key="f.field" class="py-3.5 first:pt-0">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 flex-1">
              <h3 :class="editing === f.field && inputOf(f.field) ? 'sr-only' : 'text-xs text-muted'">{{ scopeFieldName(f.field, f.label) }}</h3>
              <form v-if="editing === f.field" class="mt-1.5 flex flex-col gap-2.5" @submit.prevent="save(f)">
                <InventoryFieldInput v-if="inputOf(f.field)" v-model="value" :field="{ ...inputOf(f.field)!, help: '' }" :customer="customer" />
                <TextField v-else :model-value="String(value ?? '')" :aria-label="scopeFieldName(f.field, f.label)" :help="f.field === 'tags' ? $t('inventory.form.commas') : undefined" :maxlength="f.field === 'tags' ? 2000 : 253" autofocus @update:model-value="value = $event" />
                <div class="flex justify-end gap-2"><Button variant="ghost" size="sm" @click="editing = null">{{ $t("app.common.cancel") }}</Button><Button variant="primary" size="sm" type="submit" :loading="busy === `write ${f.field}`">{{ $t("app.common.save") }}</Button></div>
              </form>
              <template v-else>
                <p class="mt-0.5 text-sm text-ink [overflow-wrap:anywhere]">{{ scopeText(f) }}</p>
                <p v-if="f.written" class="mt-1 text-xs text-muted">{{ $t("inventory.scope.writtenBy", { name: f.written.by || $t("inventory.scope.somebody"), when: timeAgo(f.written.at) }) }}<template v-if="f.taken">{{ " " }}{{ $t("inventory.scope.insteadOf", { value: scopeText({ ...f.taken, field: f.field }) }) }}</template></p>
                <p v-else-if="f.taken" class="mt-1 text-xs text-muted" :title="fullDate(f.taken.at)">{{ $t(f.taken.source ? "inventory.scope.from" : "inventory.scope.fromUnsaid", { source: scopeSource(f.taken.source), when: timeAgo(f.taken.observedAt), name: f.taken.by || $t("inventory.scope.somebody"), approved: timeAgo(f.taken.at) }) }}</p>
              </template>
            </div>
            <Menu v-if="canChange && editing !== f.field" :items="menu(f)" placement="bottom-end"><Button variant="ghost" size="xs" icon="ellipsis" square :aria-label="$t('inventory.scope.actions', { field: scopeFieldName(f.field, f.label) })" /></Menu>
          </div>
          <div v-if="f.news" class="mt-2.5 rounded-md border border-line bg-raised px-3 py-2.5">
            <p class="flex items-center gap-1.5 text-xs font-medium text-info"><Icon name="refresh-cw" :size="13" />{{ $t("inventory.scope.now") }}</p>
            <p class="mt-1 text-sm text-ink [overflow-wrap:anywhere]">{{ scopeText({ ...f.news, field: f.field }) }}</p>
            <p class="mt-0.5 text-xs text-muted">{{ f.news.source ? $t("inventory.scope.newsFrom", { source: scopeSource(f.news.source), when: timeAgo(f.news.observedAt) }) : timeAgo(f.news.observedAt) }}</p>
            <div v-if="canChange" class="mt-2.5 flex flex-wrap gap-2">
              <Button variant="secondary" size="xs" :loading="busy === `use ${f.field}`" @click="use(f)">{{ $t("inventory.scope.use") }}</Button>
              <Button variant="ghost" size="xs" :loading="busy === `keep ${f.field}`" @click="keep(f)">{{ $t("inventory.scope.keep") }}</Button>
            </div>
          </div>
          <p v-else-if="f.gone" class="mt-1.5 flex items-start gap-1.5 text-xs text-muted"><Icon name="info" :size="13" class="mt-px shrink-0" />{{ $t("inventory.scope.gone") }}</p>
          <Button v-if="linkable(f)" class="mt-2" variant="secondary" size="xs" icon="link" @click="emit('system', String(f.value))">{{ $t("inventory.scope.link") }}</Button>
        </li>
      </ul>
      <div v-if="asset || next || (notes && fields.length > 1)" class="flex flex-wrap gap-2 border-t border-line pt-4">
        <Button v-if="asset" :as="NuxtLink" :to="`/inventory/${asset}`" variant="secondary" size="sm" icon="network">{{ $t("inventory.scope.openAsset") }}</Button>
        <Button v-if="next && !news.length" variant="primary" size="sm" @click="emit('next')">{{ $t("inventory.scope.next", { count: next }) }}</Button>
        <Button v-if="notes && fields.length > 1" variant="ghost" size="sm" icon="notebook-pen" @click="note(fields)">{{ $t("inventory.scope.addNotes") }}</Button>
      </div>
    </div>
  </Sheet>
</template>
