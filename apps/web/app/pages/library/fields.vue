<script setup lang="ts">
import type { AskedField, FieldType } from "@flawtrail/core";

// Custom fields on engagements, findings and systems: what the organisation
// tracks beyond the built-in properties (cost centre, ticket queue, data
// classification …). Report covers and components can show engagement fields.

useHead({ title: "Fields" });

type Entity = "engagement" | "finding" | "system";
interface FieldRow {
  id: string;
  entity: Entity;
  key: string;
  label: string;
  type: FieldType;
  options: string[];
  required: boolean;
  help: string;
  order: number;
  /** Null for whoever only reads them: it counts what they may not see too. */
  usedIn: number | null;
}
const { can } = useMe();
const canEdit = computed(() => can("fields.manage"));
const { data: all, refresh } = mustLoad(await useFetch<FieldRow[]>("/api/fields", { default: () => [] }));
const { load } = useWorkspace();

const route = useRoute();
const router = useRouter();
const ENTITIES: { value: Entity; label: string; record: string; where: string; required: string; key: string }[] = [
  { value: "engagement", label: "Engagement", record: "engagement", where: "Shown in the engagement settings. Can be used on report covers, in headers and in components.", required: "The report can't be delivered until it's filled in.", key: "Used in {field:key} and by components. It can't be changed later." },
  { value: "finding", label: "Finding", record: "finding", where: "Shown on each finding, also to system owners once it is released. A report theme can add more fields.", required: "The finding can't go to QA until it's filled in.", key: "Report themes can use this key to require the field. It can't be changed later." },
  { value: "system", label: "System", record: "system", where: "Shown on each system's page, for its owners and the security team.", required: "The system can't be saved until it's filled in.", key: "It can't be changed later." },
];
const entity = ref<Entity>(ENTITIES.some((e) => e.value === route.query.entity) ? (route.query.entity as Entity) : "engagement");
watch(entity, (e) => router.replace({ query: e === "engagement" ? {} : { entity: e } }));
const current = computed(() => ENTITIES.find((e) => e.value === entity.value)!);
const fields = computed(() => all.value.filter((f) => f.entity === entity.value).sort((a, b) => a.order - b.order));
const tabs = computed(() => ENTITIES.map((e) => ({ label: e.label, value: e.value, count: all.value.filter((f) => f.entity === e.value).length || undefined })));

const editing = ref<FieldRow | null>(null);
const open = ref(false);
function edit(f: FieldRow | null) {
  if (!canEdit.value) return;
  editing.value = f;
  open.value = true;
}
async function save(f: AskedField) {
  const body = { entity: entity.value, ...f };
  if (editing.value) await api(`/api/fields/${editing.value.id}`, { method: "PUT", body });
  else await api("/api/fields", { method: "POST", body });
  toast.success(`${editing.value ? "Saved" : "Added"} ${f.label}`);
  open.value = false;
  await Promise.all([refresh(), load(true)]);
}
async function remove() {
  const f = editing.value!;
  await api(`/api/fields/${f.id}`, { method: "DELETE" });
  toast.success(`Removed ${f.label}`, { description: f.usedIn ? `Values already on ${plural(f.usedIn, f.entity)} are kept.` : undefined });
  open.value = false;
  await Promise.all([refresh(), load(true)]);
}
async function move(i: number, dir: -1 | 1) {
  const list = [...fields.value];
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j]!, list[i]!];
  list.forEach((f, n) => (f.order = n + 1));
  triggerRef(all);
  await api("/api/fields/order", { method: "POST", body: { ids: list.map((f) => f.id) } });
  await load(true);
}
</script>

<template>
  <PageBody width="lg">
    <PageHeader title="Fields" description="Custom fields for engagements, findings and systems, such as cost centre or ticket queue.">
      <Button v-if="canEdit" variant="primary" icon="plus" @click="edit(null)">New {{ current.record }} field</Button>
    </PageHeader>

    <Tabs v-model="entity" aria-label="Fields on" :tabs="tabs" class="mb-4" list-class="px-0! max-sm:gap-3 max-sm:[&>button]:text-xs" />
    <p class="mb-4 text-sm text-muted">{{ current.where }}</p>

    <table v-if="fields.length" aria-label="Custom fields" class="sk-table sk-directory @[36rem]/page:table-fixed">
      <thead>
        <tr>
          <th>Field</th>
          <th class="w-28">Type</th>
          <th class="hidden w-36 @[44rem]/page:table-cell @[54rem]/page:w-44">Key</th>
          <th v-if="canEdit" class="hidden w-36 text-right @[36rem]/page:table-cell">Values</th>
          <th v-if="canEdit" class="w-20"><span class="sr-only">Order</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(f, i) in fields" :key="f.id" :data-href="canEdit || undefined" @click="edit(f)">
          <td class="py-2 @max-[36rem]/page:w-full @max-[36rem]/page:max-w-0">
            <p class="font-medium text-ink [overflow-wrap:anywhere]">
              <button v-if="canEdit" type="button" class="text-left">{{ f.label }}</button><template v-else>{{ f.label }}</template>
              <span v-if="f.required" class="ml-1 text-xs font-normal text-muted">Required</span>
            </p>
            <p v-if="f.help" class="line-clamp-2 text-xs text-muted [overflow-wrap:anywhere]" :title="f.help">{{ f.help }}</p>
          </td>
          <td class="text-ink-2">
            {{ FIELD_TYPE_LABEL[f.type] }}
            <span v-if="f.type === 'select'" class="text-xs text-muted">({{ f.options.length }})</span>
          </td>
          <td class="hidden font-mono text-xs text-muted [overflow-wrap:anywhere] @[44rem]/page:table-cell">{{ f.key }}</td>
          <td v-if="canEdit" class="hidden text-right text-xs tabular-nums text-muted @[36rem]/page:table-cell">{{ plural(f.usedIn ?? 0, f.entity) }}</td>
          <td v-if="canEdit" class="text-right whitespace-nowrap" @click.stop>
            <Button size="xs" variant="ghost" square icon="arrow-up" :aria-label="`Move ${f.label} up`" :disabled="i === 0" @click="move(i, -1)" />
            <Button size="xs" variant="ghost" square icon="arrow-down" :aria-label="`Move ${f.label} down`" :disabled="i === fields.length - 1" @click="move(i, 1)" />
          </td>
        </tr>
      </tbody>
    </table>
    <EmptyState
      v-else
      icon="list"
      :title="`No ${current.record} fields yet`"
      :description="canEdit ? `Add custom information to each ${current.record}.` : `People who manage fields can add them.`"
      compact
    >
      <Button v-if="canEdit" variant="secondary" icon="plus" @click="edit(null)">New {{ current.record }} field</Button>
    </EmptyState>

    <FieldFormDialog
      v-model:open="open"
      :title="editing ? 'Edit field' : `New ${current.record} field`"
      :field="editing"
      :key-help="current.key"
      :required-help="current.required"
      @save="save"
      @remove="remove"
    />
  </PageBody>
</template>
