<script setup lang="ts">
import type { ThemeTokens } from "@flawtrail/core";
import { BUILTIN_COMPONENTS } from "@flawtrail/renderer";
import { STARTER_EXAMPLES } from "@flawtrail/renderer/custom";
import type { MenuEntry } from "@flawtrail/ui";
import { useMediaQuery } from "@vueuse/core";

// Components testers insert with {{ in findings and report sections: the
// organisation's own, those of its themes and the built-in ones. The one that is
// chosen shows beside the list, in a theme and with a report's findings.

useHead({ title: $t("library.components.title") });

type Tab = "all" | LibraryEntry["source"];
const { can } = useMe();
const canEdit = computed(() => can("components.manage"));
const canTheme = computed(() => can("themes.manage"));
const lists = await Promise.all([
  useFetch<OwnComponent[]>("/api/components", { default: () => [] }),
  useFetch<ThemeOfComponents[]>("/api/components/themes", { default: () => [] }),
]);
const { data: own, refresh } = mustLoad(lists[0]);
const { data: ofThemes } = mustLoad(lists[1]);
const { data: ws, load } = useWorkspace();
await load();

const iconOf = (c: OwnComponent) => (c.icon && c.icon !== "puzzle" ? c.icon : (STARTER_EXAMPLES.find((e) => e.name === c.name)?.icon ?? "puzzle"));
const builtin = BUILTIN_COMPONENTS.filter((c) => !c.hidden).map(
  (c): LibraryEntry => ({ key: c.name, source: "builtin", tag: c.name, label: c.label, description: c.description, icon: c.icon, inline: c.inline, args: c.args, kind: c.inline ? "inline" : "block" }),
);
const bySource = computed(() => ({ own: own.value.map((c) => ownEntry(c, iconOf(c))), theme: ofThemes.value.flatMap(themeEntries), builtin }));

// ---- What the list shows ----
const route = useRoute();
const router = useRouter();
const inAddress = (key: string) => (typeof route.query[key] === "string" ? (route.query[key] as string) : "");
const tab = ref<Tab>((["own", "theme", "builtin"] as const).find((t) => t === inAddress("from")) ?? "all");
const search = ref(inAddress("q"));
const kind = ref<ComponentKind | "">("");
const layout = useCookie<"list" | "cards">("sk-cmp-list", { default: () => "list", maxAge: 60 * 60 * 24 * 365 });
const found = computed(() => ({
  own: findEntries(bySource.value.own, search.value, kind.value),
  theme: findEntries(bySource.value.theme, search.value, kind.value),
  builtin: findEntries(bySource.value.builtin, search.value, kind.value),
}));
const shows = (source: LibraryEntry["source"]) => tab.value === "all" || tab.value === source;
const groups = computed(() =>
  [
    { key: "own", title: $t("library.components.organisation"), entries: shows("own") ? found.value.own : [] },
    ...ofThemes.value.map((t) => ({ key: t.id, title: t.name, theme: t, entries: shows("theme") ? found.value.theme.filter((c) => c.theme!.id === t.id) : [] })),
    { key: "builtin", title: $t("library.components.builtin"), entries: shows("builtin") ? found.value.builtin : [] },
  ].filter((g) => g.entries.length),
);
const listed = computed(() => groups.value.flatMap((g) => g.entries));
const tabs = computed(() => [
  { label: $t("library.components.tabs.all"), value: "all" as Tab, count: Object.values(found.value).flat().length },
  { label: $t("library.components.organisation"), value: "own" as Tab, count: found.value.own.length },
  { label: $t("library.components.themes"), value: "theme" as Tab, count: found.value.theme.length },
  { label: $t("library.components.builtin"), value: "builtin" as Tab, count: found.value.builtin.length },
]);

// ---- The one that is shown ----
const wide = useMediaQuery("(min-width: 1024px)", { ssrWidth: 1280 });
const chosen = ref(inAddress("component"));
const sheet = ref(false);
/** Beside the list there is always one, so that the page starts with something to look at. */
const entry = computed(() => listed.value.find((c) => c.key === chosen.value) ?? (wide.value ? (listed.value[0] ?? null) : null));
function choose(c: LibraryEntry) {
  chosen.value = c.key;
  if (!wide.value) sheet.value = true;
}
watch([tab, search, chosen], () =>
  router.replace({ query: { ...(tab.value === "all" ? {} : { from: tab.value }), ...(search.value ? { q: search.value } : {}), ...(chosen.value ? { component: chosen.value } : {}) } }),
);

const themes = computed(() => ws.value?.themes ?? []);
const picked = useCookie<string>("sk-cmp-theme", { default: () => "" });
const themeId = computed({
  get: () => (themes.value.some((t) => t.id === picked.value) ? picked.value : (themes.value.find((t) => t.isDefault)?.id ?? themes.value[0]?.id ?? "")),
  set: (id) => (picked.value = id),
});
const shownIn = computed(() => entry.value?.theme?.id ?? themeId.value);
const { data: theme } = await useFetch<{ id: string; published: ThemeTokens | null; draft: ThemeTokens }>(() => `/api/themes/${shownIn.value}`, { immediate: !!shownIn.value });
const tokens = computed(() => (theme.value?.id === shownIn.value ? (theme.value.published ?? theme.value.draft) : null));

// ---- What can be done with one ----
const creating = ref(false);
const pendingDelete = ref<OwnComponent | null>(null);
const isTaken = (tag: string) => builtin.some((c) => c.tag === tag) || own.value.some((c) => c.name === tag);
const designer = (c: LibraryEntry) => (c.own ? `/library/components/${c.own.id}` : c.theme ? `/settings/themes/${c.theme.id}?component=${c.theme.component}` : null);
const mayOpen = (c: LibraryEntry) => (c.own ? canEdit.value : !!c.theme && canTheme.value);
const open = (c: LibraryEntry) => void (mayOpen(c) && navigateTo(designer(c)));

async function setEnabled(c: OwnComponent, enabled: boolean) {
  const full = await api<Record<string, unknown>>(`/api/components/${c.id}`);
  await api(`/api/components/${c.id}`, { method: "PUT", body: { ...full, enabled } });
  toast.success($t(enabled ? "library.components.isOn" : "library.components.isOff", { name: c.label }), { description: enabled ? undefined : $t("library.components.isOffAbout") });
  await Promise.all([refresh(), load(true)]);
}
async function remove(c: OwnComponent) {
  await api(`/api/components/${c.id}`, { method: "DELETE" });
  pendingDelete.value = null;
  sheet.value = false;
  toast.success($t("library.components.isDeleted", { name: c.label }));
  await Promise.all([refresh(), load(true)]);
}
/** A component that only works in its theme, and why. */
const bound = ref<{ entry: LibraryEntry; needs: string[] } | null>(null);
/** A component of the organisation that starts as this one. */
async function copy(c: LibraryEntry) {
  const label = freeLabel(c.own ? $t("library.components.copyName", { name: c.label }) : c.label, isTaken);
  const from = c.theme
    ? await api<{ component: Record<string, unknown>; needs: string[]; loses: string[] }>(`/api/components/themes/${c.theme.id}/${c.theme.component}`)
    : { component: await api<Record<string, unknown>>(`/api/components/${c.own!.id}`), needs: [], loses: [] };
  if (from.needs.length) {
    bound.value = { entry: c, needs: from.needs };
    return;
  }
  const row = await api<{ id: string }>("/api/components", { method: "POST", body: { ...from.component, name: componentTag(label), label, enabled: true } });
  if (c.theme) toast.success($t("library.components.copied", { name: label }), { description: from.loses.join(" ") || undefined });
  await load(true);
  await navigateTo(`/library/components/${row.id}`);
}
function actions(c: LibraryEntry) {
  if (!mayOpen(c)) return [];
  const label = c.theme ? $t("library.components.editInTheme") : $t(c.own?.plugin ? "library.components.view" : "library.components.openDesigner");
  return [
    { label, icon: c.own?.plugin ? "eye" : "pencil-line", to: designer(c)! },
    ...(canEdit.value ? [{ label: $t(c.theme ? "library.components.toOrganisation" : "library.components.makeCopy"), icon: "copy", onSelect: () => void copy(c) }] : []),
  ];
}
function menu(c: LibraryEntry): MenuEntry[] {
  const tag = { label: $t("library.components.copyTag"), icon: "code", onSelect: () => copyText(`<${c.tag} />`) };
  if (c.theme)
    return [
      ...(canTheme.value ? [{ label: $t("library.components.editInTheme"), icon: "pencil-line", onSelect: () => open(c) }] : []),
      ...(canEdit.value ? [{ label: $t("library.components.toOrganisation"), icon: "copy", onSelect: () => copy(c) }] : []),
      tag,
    ];
  const o = c.own;
  if (!o || !canEdit.value) return [tag];
  if (o.plugin)
    return [
      { label: $t("library.components.view"), icon: "eye", onSelect: () => open(c) },
      { label: $t("library.components.makeCopy"), icon: "copy", description: $t("library.components.makeCopyAbout"), onSelect: () => copy(c) },
      tag,
    ];
  return [
    { label: $t("library.components.openDesigner"), icon: "pencil-line", onSelect: () => open(c) },
    o.enabled
      ? { label: $t("library.components.turnOff"), icon: "eye-off", description: $t("library.components.turnOffAbout"), onSelect: () => setEnabled(o, false) }
      : { label: $t("library.components.turnOn"), icon: "eye", onSelect: () => setEnabled(o, true) },
    { label: $t("library.components.makeCopy"), icon: "copy", onSelect: () => copy(c) },
    tag,
    { separator: true as const },
    { label: $t("library.components.delete"), icon: "trash-2", danger: true, disabled: o.usedIn > 0, description: o.usedIn ? $t("library.components.inUse") : undefined, onSelect: () => (pendingDelete.value = o) },
  ];
}
</script>

<template>
  <PageBody width="xl">
    <PageHeader :title="$t('library.components.title')" :description="$t('library.components.about', { braces: '{{' })">
      <Button v-if="canEdit" variant="primary" icon="plus" @click="creating = true">{{ $t("library.components.new.button") }}</Button>
    </PageHeader>

    <Tabs v-model="tab" :tabs="tabs" class="mb-5" list-class="px-0!" :aria-label="$t('library.components.title')" />

    <div class="grid items-start gap-6 lg:grid-cols-2 2xl:grid-cols-[minmax(0,1fr)_minmax(0,40rem)]">
      <div class="min-w-0">
        <div class="mb-4 flex flex-wrap items-center gap-2">
          <TextField v-model="search" size="sm" icon="search" type="search" class="min-w-0 flex-1 basis-48 max-sm:basis-full" :placeholder="$t('library.components.search')" :aria-label="$t('library.components.search')" />
          <Select
            v-model="kind"
            size="sm"
            class="w-36 max-sm:flex-1"
            :aria-label="$t('library.components.type')"
            :options="[
              { label: $t('library.components.anyType'), value: '' },
              { label: $t('library.components.kind.block'), value: 'block' },
              { label: $t('library.components.kind.inline'), value: 'inline' },
              { label: $t('library.components.kind.override'), value: 'override' },
            ]"
          />
          <Segmented
            v-model="layout"
            icon-only
            :aria-label="$t('library.components.layout')"
            :options="[
              { label: $t('library.components.asList'), value: 'list', icon: 'list' },
              { label: $t('library.components.asCards'), value: 'cards', icon: 'layout-grid' },
            ]"
          />
          <span role="status" class="sr-only">{{ $t("library.components.found", { count: listed.length }) }}</span>
        </div>

        <section v-for="g in groups" :key="g.key" class="mb-7">
          <div v-if="tab === 'all' || 'theme' in g" class="mb-1.5 flex min-h-8 flex-wrap items-center gap-2 px-3">
            <h2 class="text-sm font-semibold text-ink [overflow-wrap:anywhere]">{{ g.title }}</h2>
            <span class="text-xs tabular-nums text-muted">{{ g.entries.length }}</span>
            <template v-if="'theme' in g && g.theme">
              <Badge v-if="!g.theme.published" tone="muted">{{ $t("library.components.notPublished") }}</Badge>
              <LinkButton v-if="canTheme" size="xs" variant="ghost" class="ml-auto" :to="`/settings/themes/${g.theme.id}`" :aria-label="$t('library.components.manageThisTheme', { name: g.theme.name })">
                {{ $t("library.components.manageTheme") }}
              </LinkButton>
            </template>
          </div>
          <ComponentRows :entries="g.entries" :chosen="entry?.key ?? null" :cards="layout === 'cards'" :menu="menu" @choose="choose" @open="open" />
        </section>

        <template v-if="!listed.length">
          <EmptyState v-if="search || kind" icon="search" :title="$t('library.components.none.title')" :description="$t('library.components.none.about')" compact />
          <EmptyState v-else-if="tab === 'theme'" icon="palette" :title="$t('library.components.none.themes')" :description="$t('library.components.none.themesAbout')" compact />
          <EmptyState v-else icon="puzzle" :title="$t('library.components.none.own')" :description="$t('library.components.none.ownAbout')" compact>
            <Button v-if="canEdit" icon="plus" @click="creating = true">{{ $t("library.components.new.button") }}</Button>
          </EmptyState>
        </template>
      </div>

      <aside v-if="wide && entry" class="sk-scroll sk-card sticky top-0 max-h-[calc(100dvh-6rem)] overflow-y-auto p-4 max-lg:hidden xl:p-5" :aria-label="$t('library.components.preview')">
        <ComponentPreview v-model:theme="themeId" :entry="entry" :tokens="tokens" :themes="themes" :menu="menu(entry)" :actions="actions(entry)" />
      </aside>
    </div>

    <!-- Where there is no room beside the list. -->
    <Sheet v-model:open="sheet" :title="entry?.label" width-class="w-[min(100vw,560px)]">
      <div v-if="entry" class="sk-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <ComponentPreview v-model:theme="themeId" :entry="entry" :tokens="tokens" :themes="themes" :menu="menu(entry)" :actions="actions(entry)" in-sheet />
      </div>
    </Sheet>

    <Dialog :open="!!pendingDelete" :title="$t('library.components.deleteTitle')" size="sm" @update:open="(v) => { if (!v) pendingDelete = null }">
      <p class="text-sm text-ink-2">{{ $t("library.components.deleteAbout", { name: pendingDelete?.label ?? "" }) }}</p>
      <template #footer>
        <Button variant="ghost" @click="pendingDelete = null">{{ $t("app.common.cancel") }}</Button>
        <Button variant="danger" @click="pendingDelete && remove(pendingDelete)">{{ $t("library.components.delete") }}</Button>
      </template>
    </Dialog>
    <Dialog :open="!!bound" :title="$t('library.components.bound.title')" size="sm" @update:open="(v) => { if (!v) bound = null }">
      <p class="text-sm leading-relaxed text-ink-2">{{ $t("library.components.bound.about", { name: bound?.entry.label ?? "", theme: bound?.entry.theme?.name ?? "" }) }}</p>
      <ul class="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-2">
        <li v-for="n in bound?.needs" :key="n" class="[overflow-wrap:anywhere]">{{ n }}</li>
      </ul>
      <template #footer>
        <Button variant="ghost" @click="bound = null">{{ $t("app.common.cancel") }}</Button>
        <LinkButton v-if="bound && canTheme" variant="primary" :to="designer(bound.entry)!">{{ $t("library.components.editInTheme") }}</LinkButton>
      </template>
    </Dialog>
    <NewComponentDialog v-model:open="creating" :taken="own.map((c) => c.name)" />
  </PageBody>
</template>
