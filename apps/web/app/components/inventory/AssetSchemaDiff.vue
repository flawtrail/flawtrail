<script setup lang="ts">
import { Badge, Button, Dialog, LoadingText, Select } from "@flawtrail/ui";
import type { schemaDiff, schemaVersions } from "../../../server/utils/inventory/route-history";

const props = defineProps<{ url: string; route: string; mayExport: boolean }>();
const open = defineModel<boolean>("open", { default: false });
type Versions = Awaited<ReturnType<typeof schemaVersions>>;
type Diff = NonNullable<Awaited<ReturnType<typeof schemaDiff>>>;
const versions = shallowRef<Versions>();
const from = ref("");
const to = ref("");
const diff = shallowRef<Diff>();
const loading = ref(false);
const failed = ref(false);
const tones = { added: "success", removed: "danger", changed: "warning" } as const;
const choices = computed(() => versions.value?.versions.map(v => ({
  value: String(v.version), label: "v" + v.version + " · " + formatDate(v.at, { day: "numeric", month: "short", year: "numeric" }),
})) ?? []);
const older = ref(false);
const moreFailed = ref(false);
let request = 0;

async function load(page = 1) {
  const id = ++request;
  failed.value = false;
  loading.value = true;
  diff.value = undefined;
  try {
    if (!versions.value) {
      const list = await api<Versions>(props.url, { query: { part: "versions" }, quiet: true });
      if (id !== request) return;
      versions.value = list;
      if (list.versions.length < 2) return;
      from.value = String(list.versions[1]!.version);
      to.value = String(list.versions[0]!.version);
    }
    const result = await api<Diff>(props.url, { query: { part: "diff", from: from.value, to: to.value, page }, quiet: true });
    if (id === request) diff.value = result;
  } catch {
    if (id === request) failed.value = true;
  } finally {
    if (id === request) loading.value = false;
  }
}

async function more() {
  const list = versions.value;
  if (!list?.nextBefore || older.value) return;
  older.value = true;
  moreFailed.value = false;
  try {
    const result = await api<Versions>(props.url, { query: { part: "versions", before: list.nextBefore }, quiet: true });
    if (versions.value === list) versions.value = { ...result, versions: [...list.versions, ...result.versions] };
  } catch {
    moreFailed.value = true;
  } finally {
    older.value = false;
  }
}
function swap() {
  [from.value, to.value] = [to.value, from.value];
  void load();
}
watch(open, (show) => {
  request++;
  if (show) {
    versions.value = undefined;
    moreFailed.value = false;
    void load();
  }
});
</script>

<template>
  <Dialog v-model:open="open" size="xl" :title="$t('inventory.routes.compare')" :description="route">
    <template v-if="choices.length > 1">
      <div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-1.5 sm:gap-3">
        <Select v-model="from" :label="$t('inventory.routes.from')" :options="choices" @update:model-value="load()" />
        <Button icon="arrow-left-right" square variant="ghost" :aria-label="$t('inventory.routes.swap')" @click="swap" />
        <Select v-model="to" :label="$t('inventory.routes.to')" :options="choices" @update:model-value="load()" />
      </div>
      <Button v-if="versions?.nextBefore" class="mt-1" size="sm" variant="ghost" :loading="older" @click="more">
        {{ moreFailed ? $t("inventory.routes.again") : $t("inventory.routes.olderSchemas") }}
      </Button>
    </template>
    <div class="mt-4" aria-live="polite">
      <p v-if="failed" role="alert" class="text-sm text-danger">
        {{ $t("inventory.routes.diffError") }}
        <Button variant="ghost" size="sm" @click="load()">{{ $t("inventory.routes.again") }}</Button>
      </p>
      <LoadingText v-else-if="loading">{{ $t("app.filter.loading") }}</LoadingText>
      <p v-else-if="choices.length < 2" class="text-sm text-muted">{{ $t("inventory.routes.needTwo") }}</p>
      <p v-else-if="diff?.total === 0" class="rounded-lg bg-sunken p-4 text-sm text-muted">{{ $t("inventory.routes.same") }}</p>
      <template v-else-if="diff">
        <div class="mb-3 flex flex-wrap items-center gap-2">
          <Badge v-for="(count, kind) in diff.counts" :key="kind" :tone="tones[kind]">{{ count }} {{ $t(`inventory.routes.diff.${kind}`) }}</Badge>
        </div>
        <ol class="sk-scroll divide-y divide-line overflow-auto rounded-xl border border-line sm:max-h-[49dvh]">
          <li v-for="(change, i) in diff.changes" :key="i" class="p-3 sm:px-4">
            <div class="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span class="text-xs font-medium" :class="{ 'text-danger': change.kind === 'removed', 'text-success': change.kind === 'added', 'text-warning': change.kind === 'changed' }">{{ $t(`inventory.routes.diff.${change.kind}`) }}</span>
              <code class="text-[0.8125rem] font-semibold text-ink [overflow-wrap:anywhere]"><template v-if="change.beforePath">{{ change.beforePath }} → </template>{{ change.path }}</code>
            </div>
            <div class="grid gap-1 sm:grid-cols-2 sm:gap-2">
              <code v-if="change.before !== undefined" class="delta minus"><span aria-hidden="true">−</span>{{ change.before }}</code>
              <code v-if="change.after !== undefined" class="delta plus sm:col-start-2"><span aria-hidden="true">+</span>{{ change.after }}</code>
            </div>
          </li>
        </ol>
        <InventoryPager :page="diff.page" :per="diff.per" :total="diff.total" @change="load" />
      </template>
    </div>
    <template v-if="mayExport && choices.length > 1" #footer>
      <Button v-for="v in new Set([from, to])" :key="v" size="sm" icon="file-down" @click="downloadFile(url + '?part=download&version=' + v)">
        {{ $t("inventory.routes.saveVersion", { v }) }}
      </Button>
    </template>
  </Dialog>
</template>

<style scoped>
.delta{display:flex;gap:.65rem;border-radius:.375rem;padding:.5rem .65rem;overflow-wrap:anywhere;font-size:.75rem;background:color-mix(in srgb,currentColor 7%,transparent)}
.delta span{font-weight:700;user-select:none}
.minus{color:var(--sk-danger)}
.plus{color:var(--sk-success)}
</style>
