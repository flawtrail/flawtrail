<script setup lang="ts">
import { SEVERITIES, SEVERITY_META, owaspName, rank, type Severity } from "@flawtrail/core";
import { languageName } from "@flawtrail/i18n";

// The finding template library: findings the team writes again and again
// (missing headers, IDOR, weak TLS …), kept once and copied into engagements.

useHead({ title: "Finding templates" });

interface TemplateRow {
  id: string;
  title: string;
  category: string;
  severity: Severity;
  cvss: { vector: string; score: number; version: string } | null;
  cwe: string;
  cweName: string;
  owasp: string;
  tags: string[];
  language: string;
  archived: boolean;
  updatedAt: string;
  usedBy: number;
}
interface Listing {
  templates: TemplateRow[];
  categories: { name: string; count: number }[];
}

const { can } = useMe();
const { load, searchTerms } = useWorkspace();
onMounted(() => void load().catch(() => null));
const canEdit = computed(() => can("library.manage"));
const route = useRoute();
const router = useRouter();

const query = ref(typeof route.query.q === "string" ? route.query.q : "");
const severity = ref<string>(typeof route.query.severity === "string" ? route.query.severity : "");
const archived = ref(route.query.archived === "1");
watch([query, severity, archived], () =>
  router.replace({ query: { ...(query.value ? { q: query.value } : {}), ...(severity.value ? { severity: severity.value } : {}), ...(archived.value ? { archived: "1" } : {}) } }),
);

const { data, error, refresh, pending } = canFail(await useFetch<Listing>("/api/finding-templates", {
  query: computed(() => ({ archived: archived.value ? "1" : "0" })),
  default: () => ({ templates: [], categories: [] }),
}));

// Search runs in the browser: the library is small and it should feel instant.
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  const cwe = q.replace(/^cwe-/, "");
  const terms = searchTerms(q);
  return data.value.templates.filter((t) => {
    if (severity.value && t.severity !== severity.value) return false;
    if (!q) return true;
    return (
      terms.some((s) => t.title.toLowerCase().includes(s)) ||
      t.category.toLowerCase().includes(q) ||
      (cwe && t.cwe === cwe) ||
      t.owasp.toLowerCase().includes(q) ||
      t.tags.some((g) => terms.some((s) => g.includes(s)))
    );
  });
});
const groups = computed(() => {
  const by = new Map<string, TemplateRow[]>();
  for (const t of filtered.value) by.set(t.category, [...(by.get(t.category) ?? []), t]);
  return [...by]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, rows]) => ({ category, rows: rows.sort((a, b) => rank(b.severity) - rank(a.severity) || a.title.localeCompare(b.title)) }));
});
const counts = computed(() => {
  const c: Record<string, number> = {};
  for (const t of data.value.templates) c[t.severity] = (c[t.severity] ?? 0) + 1;
  return c;
});
const severityOptions = computed(() => [
  { label: "All severities", value: "" },
  ...SEVERITIES.map((s) => ({ label: `${SEVERITY_META[s].label}${counts.value[s] ? ` (${counts.value[s]})` : ""}`, value: s })),
]);

// ── New template ──
const creating = ref(false);
const form = reactive({ title: "", category: "", severity: "medium" as Severity });
function startNew() {
  Object.assign(form, { title: "", category: data.value.categories[0]?.name ?? "Web", severity: "medium" });
  creating.value = true;
}
const busy = ref(false);
async function create() {
  if (!form.title.trim() || !form.category.trim()) return;
  busy.value = true;
  try {
    const t = await api<{ id: string }>("/api/finding-templates", { method: "POST", body: { title: form.title.trim(), category: form.category.trim(), severity: form.severity } });
    creating.value = false;
    await load(true);
    await navigateTo(`/library/templates/${t.id}`);
  } finally {
    busy.value = false;
  }
}

const importing = ref(false);
const loaded = useAfterLoad();
async function imported() {
  archived.value = false;
  await Promise.all([refresh(), load(true)]);
}

function open(t: TemplateRow) {
  void navigateTo(`/library/templates/${t.id}`);
}
</script>

<template>
  <PageBody width="xl">
    <PageHeader title="Finding templates" description="Prewritten findings that testers can start from. Each finding gets its own copy, so changes to a template don't affect existing findings.">
      <template v-if="canEdit">
        <Button variant="secondary" icon="file-input" @click="importing = true">Import</Button>
        <Button variant="primary" icon="plus" @click="startNew">New template</Button>
      </template>
    </PageHeader>

    <div class="mb-4 flex flex-wrap items-center gap-2">
      <TextField v-model="query" size="sm" icon="search" placeholder="Search title, CWE, OWASP or tag" class="w-full sm:w-80" aria-label="Search templates" />
      <Select v-model="severity" size="sm" :options="severityOptions" class="min-w-0 flex-1 sm:w-44 sm:flex-none" aria-label="Severity" />
      <span class="ml-auto text-xs tabular-nums text-muted max-sm:sr-only" aria-live="polite">{{ plural(filtered.length, "template") }}</span>
      <Segmented
        :model-value="archived ? 'archived' : 'active'"
        size="xs"
        aria-label="Templates to show"
        :options="[
          { label: 'In use', value: 'active' },
          { label: 'Archived', value: 'archived' },
        ]"
        @update:model-value="(v) => (archived = v === 'archived')"
      />
    </div>

    <table v-if="groups.length" aria-label="Finding templates" class="sk-table sk-directory sm:table-fixed">
      <thead>
        <tr>
          <th class="sm:w-28">Severity</th>
          <th class="max-sm:w-full">Template</th>
          <th class="hidden w-24 md:table-cell">CWE</th>
          <th class="hidden w-24 lg:table-cell">OWASP</th>
          <th class="hidden w-28 sm:table-cell">CVSS</th>
          <th class="hidden w-28 text-right sm:table-cell">Used</th>
        </tr>
      </thead>
      <tbody v-for="g in groups" :key="g.category">
        <tr class="pointer-events-none">
          <th scope="rowgroup" colspan="6" class="!h-9 bg-sunken/60">
            <span class="text-xs font-semibold text-ink-2">{{ g.category }}</span>
            <span class="ml-2 text-xs tabular-nums text-faint">{{ g.rows.length }}</span>
          </th>
        </tr>
        <tr v-for="t in g.rows" :key="t.id" data-href @click="open(t)">
          <td class="max-sm:pr-0"><SeverityBadge :severity="t.severity" /></td>
          <td class="py-3 max-sm:max-w-0">
            <p class="font-medium text-ink [overflow-wrap:anywhere]"><NuxtLink :to="`/library/templates/${t.id}`" @click.stop>{{ t.title }}</NuxtLink></p>
            <p v-if="t.tags.length || t.language !== 'en'" class="mt-0.5 flex flex-wrap items-center gap-1">
              <Tag v-if="t.language !== 'en'">{{ languageName(t.language) }}</Tag>
              <Tag v-for="g2 in t.tags.slice(0, 4)" :key="g2" class="[overflow-wrap:anywhere]">{{ g2 }}</Tag>
            </p>
          </td>
          <td class="hidden md:table-cell">
            <Tooltip v-if="t.cwe" :content="t.cweName || `CWE-${t.cwe}`">
              <span class="font-mono text-xs text-ink-2">CWE-{{ t.cwe }}</span>
            </Tooltip>
            <span v-else class="text-xs text-faint">—</span>
          </td>
          <td class="hidden lg:table-cell">
            <Tooltip v-if="t.owasp" :content="owaspName(t.owasp)">
              <span class="font-mono text-xs text-ink-2">{{ t.owasp }}</span>
            </Tooltip>
            <span v-else class="text-xs text-faint">—</span>
          </td>
          <td class="hidden sm:table-cell">
            <CvssBadge :cvss="t.cvss" :rated="t.severity" />
          </td>
          <td class="hidden text-right text-xs tabular-nums text-muted sm:table-cell">{{ t.usedBy ? plural(t.usedBy, "finding") : "Not used yet" }}</td>
        </tr>
      </tbody>
    </table>
    <LoadFailed v-else-if="error" title="Couldn't load the templates" :again="refresh" />
    <EmptyState
      v-else-if="!pending"
      icon="file-text"
      :title="query || severity ? 'No templates match' : archived ? 'No archived templates' : 'No templates yet'"
      :description="
        query || severity
          ? 'Try another search, or clear the filters.'
          : archived
            ? 'Archived templates are listed here. They are hidden from testers.'
            : canEdit
              ? 'Create a template for a finding you report often, such as missing security headers. Testers can then start from it.'
              : 'Templates are added by people who manage the library.'
      "
    >
      <Button v-if="query || severity" variant="secondary" @click="(query = ''), (severity = '')">Clear filters</Button>
      <template v-else-if="canEdit && !archived">
        <Button variant="primary" icon="plus" @click="startNew">New template</Button>
        <Button variant="secondary" icon="file-input" @click="importing = true">Import from files</Button>
      </template>
    </EmptyState>

    <LazyImportTemplatesDialog v-if="canEdit && (loaded || importing)" v-model:open="importing" @imported="imported" />

    <Dialog v-model:open="creating" title="New finding template" size="md">
      <form class="flex flex-col gap-4" @submit.prevent="create">
        <TextField v-model="form.title" label="Title" placeholder="e.g. Missing HTTP security headers" autofocus required help="The title as it should appear in reports." />
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="flex flex-col gap-1.5">
            <TextField v-model="form.category" label="Category" placeholder="e.g. Configuration" required />
            <div v-if="data.categories.length" class="flex flex-wrap gap-1">
              <button
                v-for="c in data.categories"
                :key="c.name"
                type="button"
                :class="['rounded-xs px-1.5 py-0.5 text-2xs transition-colors', form.category === c.name ? 'bg-active text-ink' : 'bg-sunken text-muted hover:text-ink']"
                @click="form.category = c.name"
              >
                {{ c.name }}
              </button>
            </div>
          </div>
          <Select v-model="form.severity" label="Severity" :options="SEVERITIES.map((s) => ({ label: SEVERITY_META[s].label, value: s }))" />
        </div>
      </form>
      <template #footer>
        <Button variant="ghost" @click="creating = false">Cancel</Button>
        <Button variant="primary" :loading="busy" :disabled="!form.title.trim() || !form.category.trim()" @click="create">Create and open</Button>
      </template>
    </Dialog>
  </PageBody>
</template>
