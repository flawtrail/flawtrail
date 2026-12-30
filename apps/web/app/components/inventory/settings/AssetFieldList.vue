<script setup lang="ts">
import { Button, Dialog, Icon, Menu, Tag, toast, type MenuEntry } from "@flawtrail/ui";
import type { AssetFieldType, ThingType } from "@flawtrail/core/inventory";

// The fields that assets have: which kind, for which assets, and in which order they stand.
const { data, refresh } = canFail(await useFetch("/api/inventory/settings/fields", { key: "inventory-settings-fields" }));
const all = computed(() => data.value?.items ?? []);
const fields = computed(() => all.value.filter((f) => !f.archived));
const archived = computed(() => all.value.filter((f) => f.archived));
const showArchived = ref(false);

const sheet = ref(false);
const editing = ref<AssetFieldRow | null>(null);
function edit(f: AssetFieldRow | null) {
  editing.value = f;
  sheet.value = true;
}

const said = ref("");
async function move(from: number, to: number) {
  if (from === to || to < 0 || to >= fields.value.length) return;
  const f = fields.value[from]!;
  const next = [...moved(fields.value, from, to), ...archived.value];
  data.value = { items: next };
  said.value = $t("inventory.settings.movedTo", { name: f.label, place: to + 1, of: fields.value.length });
  try {
    await api("/api/inventory/settings/fields/order", { method: "POST", body: { ids: next.map((x) => x.id) } });
  } catch {
    // Said already. The list is what the server has.
    await refresh();
  }
}
const row = useReorder(move);
const moving = (i: number): MenuEntry[] => [
  { label: $t("inventory.settings.up"), icon: "arrow-up", disabled: i === 0, onSelect: () => void move(i, i - 1) },
  { label: $t("inventory.settings.down"), icon: "arrow-down", disabled: i === fields.value.length - 1, onSelect: () => void move(i, i + 1) },
];
const menu = (f: AssetFieldRow): MenuEntry[] => [
  { label: $t("inventory.settings.fields.edit"), icon: "pencil-line", onSelect: () => edit(f) },
  ...(f.builtIn ? [] : [
    { label: $t(f.archived ? "inventory.form.restore" : "inventory.form.archive"), icon: f.archived ? "archive-restore" : "archive", onSelect: () => (f.archived ? void setArchived(f, false).catch(() => {}) : ask(f, "archive")) },
    { label: $t("inventory.form.delete"), icon: "trash-2", danger: true, disabled: f.usedIn > 0, description: f.usedIn ? $t("inventory.settings.fields.archiveInstead") : undefined, onSelect: () => ask(f, "delete") },
  ]),
];

// ── Putting one away ──
const about = shallowRef<AssetFieldRow | null>(null);
const what = ref<"archive" | "delete">("archive");
const asking = ref(false);
const busy = ref(false);
function ask(f: AssetFieldRow, w: "archive" | "delete") {
  [about.value, what.value, asking.value] = [f, w, true];
}
async function setArchived(f: AssetFieldRow, on: boolean) {
  await api(`/api/inventory/settings/fields/${f.id}/state`, { method: "POST", body: { archived: on } });
  await refresh();
  if (!on && !archived.value.length) showArchived.value = false;
  toast.success($t(on ? "inventory.settings.fields.archived" : "inventory.settings.fields.restored", { name: f.label }));
}
async function goOn() {
  const f = about.value!;
  busy.value = true;
  try {
    if (what.value === "archive") await setArchived(f, true);
    else {
      await api(`/api/inventory/settings/fields/${f.id}`, { method: "DELETE" });
      await refresh();
      toast.success($t("inventory.settings.fields.deleted", { name: f.label }));
    }
    asking.value = false;
  } catch {
    // Said already.
  } finally {
    busy.value = false;
  }
}
const forWhom = (f: AssetFieldRow) => (f.appliesTo.length ? f.appliesTo.map((t) => $t(`inventory.settings.types.name.${t as ThingType}`)).join(", ") : $t("inventory.settings.fields.allAssets"));
const marks = (f: AssetFieldRow) => [f.required && $t("inventory.settings.fields.required"), f.shared && $t("inventory.settings.fields.sharedMark")].filter((x): x is string => !!x);
</script>

<template>
  <section class="sk-card mb-5 p-5 sm:p-6">
    <header class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 class="sk-card-title">{{ $t("inventory.settings.tabs.fields") }}</h2>
        <p class="mt-1 max-w-2xl text-xs leading-relaxed text-muted">{{ $t("inventory.settings.fields.help") }}</p>
      </div>
      <Button size="sm" icon="plus" @click="edit(null)">{{ $t("inventory.settings.fields.add") }}</Button>
    </header>
    <LoadFailed v-if="!data" :title="$t('inventory.settings.failed')" :again="refresh" />
    <table v-else class="w-full table-fixed text-sm" :aria-label="$t('inventory.settings.tabs.fields')">
      <thead>
        <tr class="border-b border-line text-left text-xs text-muted">
          <th scope="col" class="w-9 pb-2"><span class="sr-only">{{ $t("inventory.settings.fields.order") }}</span></th>
          <th scope="col" class="pb-2 pl-1 font-medium">{{ $t("inventory.settings.fields.field") }}</th>
          <th scope="col" class="w-[22%] pb-2 font-medium max-sm:hidden">{{ $t("inventory.settings.fields.type") }}</th>
          <th scope="col" class="w-[26%] pb-2 font-medium max-md:hidden">{{ $t("inventory.settings.fields.appliesTo") }}</th>
          <th scope="col" class="w-20 pb-2 text-right font-medium max-md:hidden">{{ $t("inventory.settings.fields.usedIn") }}</th>
          <th scope="col" class="w-11 pb-2"><span class="sr-only">{{ $t("inventory.settings.fields.actions") }}</span></th>
        </tr>
      </thead>
      <tbody class="divide-y divide-line">
        <tr v-for="(f, i) in fields" :key="f.id" v-bind="row(i)" :class="['align-top', row(i).class]">
          <td class="py-2"><Menu :items="moving(i)"><Button variant="ghost" size="xs" square icon="grip-vertical" class="cursor-grab text-faint" :aria-label="$t('inventory.settings.move', { name: f.label })" /></Menu></td>
          <td class="py-2 pl-1">
            <button type="button" class="block max-w-full text-left font-medium text-ink [overflow-wrap:anywhere] hover:underline" @click="edit(f)">{{ f.label }}</button>
            <span class="block font-mono text-xs text-muted [overflow-wrap:anywhere]">{{ f.key }}</span>
            <span v-if="marks(f).length" class="mt-1 flex flex-wrap gap-1"><Tag v-for="m in marks(f)" :key="m">{{ m }}</Tag></span>
            <span class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted sm:hidden"><span>{{ fieldTypeName(f.type as AssetFieldType) }}</span><span>{{ forWhom(f) }}</span></span>
          </td>
          <td class="py-2 pr-3 text-ink-2 max-sm:hidden"><span class="inline-flex items-center gap-1.5"><Icon :name="fieldTypeIcon(f.type as AssetFieldType)" :size="14" class="shrink-0 text-muted" />{{ fieldTypeName(f.type as AssetFieldType) }}</span></td>
          <td class="py-2 pr-3 text-ink-2 max-md:hidden">{{ forWhom(f) }}</td>
          <td class="py-2 text-right text-ink-2 tabular-nums max-md:hidden">{{ formatNumber(f.usedIn) }}</td>
          <td class="py-2 text-right"><Menu :items="menu(f)" placement="bottom-end"><Button variant="ghost" size="xs" square icon="ellipsis" :aria-label="$t('inventory.settings.fields.more', { name: f.label })" /></Menu></td>
        </tr>
      </tbody>
    </table>
    <p class="sr-only" aria-live="polite">{{ said }}</p>
    <div v-if="archived.length" class="mt-4 border-t border-line pt-3">
      <Button variant="ghost" size="xs" :icon="showArchived ? 'chevron-down' : 'chevron-right'" :aria-expanded="showArchived" @click="showArchived = !showArchived">{{ $t("inventory.settings.fields.inArchive", { count: archived.length }) }}</Button>
      <ul v-if="showArchived" class="mt-2 divide-y divide-line rounded-md border border-line">
        <li v-for="f in archived" :key="f.id" class="flex items-center gap-3 px-3 py-2">
          <span class="min-w-0 flex-1 text-sm"><span class="block font-medium text-ink-2 [overflow-wrap:anywhere]">{{ f.label }}</span><span class="flex flex-wrap gap-x-3 text-xs text-muted"><span>{{ fieldTypeName(f.type as AssetFieldType) }}</span><span>{{ $t("inventory.list.assets", { count: f.usedIn }) }}</span></span></span>
          <Menu :items="menu(f)" placement="bottom-end"><Button variant="ghost" size="xs" square icon="ellipsis" :aria-label="$t('inventory.settings.fields.more', { name: f.label })" /></Menu>
        </li>
      </ul>
    </div>
  </section>

  <AssetFieldSheet v-model:open="sheet" :field="editing" :taken="all.map((f) => f.key)" @saved="refresh" />
  <Dialog v-model:open="asking" :title="$t(what === 'archive' ? 'inventory.settings.fields.archiveTitle' : 'inventory.settings.fields.deleteTitle', { name: about?.label ?? '' })" size="sm">
    <p class="text-sm text-ink-2">{{ what === "delete" ? $t("inventory.settings.fields.deleteHelp") : about?.usedIn ? $t("inventory.settings.fields.archiveHelp", { count: about.usedIn }) : $t("inventory.settings.fields.archiveEmpty") }}</p>
    <template #footer>
      <Button variant="ghost" @click="asking = false">{{ $t("app.common.cancel") }}</Button>
      <Button :variant="what === 'delete' ? 'danger' : 'primary'" :loading="busy" @click="goOn">{{ $t(what === "delete" ? "inventory.form.delete" : "inventory.form.archive") }}</Button>
    </template>
  </Dialog>
</template>
