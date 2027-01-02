<script setup lang="ts">
import { Button, Dialog, Select, Tabs, toast } from "@flawtrail/ui";
import { POLICY_PARTS, type PolicyPart } from "@flawtrail/core/inventory";
import type { InternalApi } from "nitropack/types";

// How the asset inventory works, for everybody or for one customer. Which tab, and whose settings, is in the address.

useHead({ title: () => $t("inventory.title") });
const route = useRoute();
const router = useRouter();

const ICONS = { general: "settings", types: "layers", fields: "tag", tags: "tags", enrichment: "sparkles", sources: "database", images: "image", access: "lock" } as const;
type SettingsTab = keyof typeof ICONS;
const TABS = Object.keys(ICONS) as SettingsTab[];
/** Those that can be different for one customer. They are one form, saved together. */
const POLICY: readonly SettingsTab[] = ["general", "types", "tags", "enrichment", "images", "access"];
const tabIn = (q: unknown): SettingsTab => TABS.find((t) => t === q) ?? "general";
const tab = computed<SettingsTab>({
  get: () => tabIn(route.query.tab),
  set: (t) => void router.replace({ query: { ...(t !== "general" && { tab: t }), ...(route.query.customer && { customer: route.query.customer }) } }),
});
const tabs = computed(() => TABS.map((value) => ({ value, label: $t(`inventory.settings.tabs.${value}`), icon: ICONS[value] })));
const onPolicy = computed(() => POLICY.includes(tab.value));

const whose = computed(() => (typeof route.query.customer === "string" ? route.query.customer : ""));
const { data, refresh } = mustLoad(await useFetch("/api/inventory/settings", { query: computed(() => ({ customer: whose.value || undefined })), key: "inventory-settings" }));
const settings = computed(() => data.value!);
const customer = computed(() => { const c = settings.value.customers.find((x) => x.id === settings.value.customer); return c ? { id: c.id, name: c.name } : null; });
const { data: access, refresh: loadAccess } = await useFetch("/api/inventory/settings/access", { immediate: tab.value === "access", lazy: true });
watch(tab, (t) => t === "access" && !access.value && void loadAccess());

const draft = ref(partsOf(settings.value.policy));
const roles = ref<Record<string, string[]>>({});
function discard() {
  draft.value = partsOf(settings.value.policy);
  roles.value = {};
}
watch(settings, discard);
const link = (c: string | null) => { const q = new URLSearchParams({ ...(tab.value !== "general" && { tab: tab.value }), ...(c && { customer: c }), ...(typeof route.query.type === "string" && { type: route.query.type }) }).toString(); return `/settings/inventory${q ? `?${q}` : ""}`; };
provideInventorySettings({ data: settings, draft, customer, roles, link });

const changed = computed(() => POLICY_PARTS.filter((p) => !sameSetting(draft.value[p], settings.value.policy[p])));
const problem = computed(() => givesProblem("findings", draft.value.findings) ?? givesProblem("engagements", draft.value.engagements));
const dirty = computed(() => !!changed.value.length || !!Object.keys(roles.value).length);

// ── Saving, and what goes because of it ──
type PolicyImpact = NonNullable<InternalApi["/api/inventory/settings"]["patch"]["impact"]>;
const saving = ref(false);
const impact = shallowRef<PolicyImpact | null>(null);
const answer = shallowRef<((go: boolean) => void) | null>(null);
const asking = computed({ get: () => !!answer.value, set: (on) => !on && reply(false) });
function reply(go: boolean) {
  answer.value?.(go);
  answer.value = null;
}
/** Only these can make something go. */
const removes = (p: PolicyPart) => p === "history" || p === "records" || p === "images" || p.startsWith("types.");
const body = computed(() => ({ customer: settings.value.customer, set: Object.fromEntries(changed.value.map((p) => [p, draft.value[p]])) }));
async function save(): Promise<boolean> {
  if (!dirty.value || problem.value || saving.value) return false;
  saving.value = true;
  try {
    if (changed.value.some(removes)) {
      const { impact: goes } = await api<{ impact: PolicyImpact }>("/api/inventory/settings", { method: "PATCH", body: { ...body.value, preview: true } });
      impact.value = goes;
      if ((goes.history.changes || goes.records || goes.images || goes.originals || goes.archive) && !(await new Promise<boolean>((resolve) => (answer.value = resolve)))) return false;
    }
    const some = changed.value.length;
    if (some) await api("/api/inventory/settings", { method: "PATCH", body: body.value });
    for (const [id, has] of Object.entries(roles.value)) {
      const before = access.value?.roles.find((r) => r.id === id)?.has ?? [];
      await api(`/api/inventory/settings/access/${id}`, { method: "PUT", body: { add: has.filter((p) => !(before as string[]).includes(p)), remove: before.filter((p) => !has.includes(p)) } });
    }
    await Promise.all([refresh(), Object.keys(roles.value).length ? loadAccess() : null]);
    discard();
    toast.success($t("inventory.settings.saved"), some ? { description: $t("inventory.settings.follows") } : undefined);
    return true;
  } catch {
    // Said already. Half of it can be saved, so what stands here is what the server has, with the rest still to save.
    return false;
  } finally {
    saving.value = false;
  }
}
const goes = computed(() => {
  const i = impact.value;
  if (!i) return [];
  return [
    i.history.changes && $t("inventory.settings.goes.changes", { count: i.history.changes, assets: $t("inventory.list.assets", { count: i.history.assets }), since: i.history.since ? formatDate(i.history.since, { day: "numeric", month: "short", year: "numeric" }) : "" }),
    i.records && $t("inventory.settings.goes.records", { count: i.records }),
    i.images && $t("inventory.settings.goes.images", { count: i.images }),
    i.originals && $t("inventory.settings.goes.originals", { count: i.originals }),
    i.archive && $t("inventory.settings.goes.archive", { count: i.archive }),
  ].filter((x): x is string => !!x);
});
const forGood = computed(() => !!impact.value && !!(impact.value.history.changes || impact.value.records || impact.value.images || impact.value.originals));

const leave = useLeaveGuard(dirty, save, discard);
// Another customer, or a tab with a form of its own, has no room for these changes.
onBeforeRouteUpdate((to, from) => (to.query.customer !== from.query.customer || !POLICY.includes(tabIn(to.query.tab)) ? leave.ask() : true));

// ── The way back ──
const last = useLastList();
const back = ref(last.value ? listPath(last.value.query) : "/inventory");
onMounted(() => {
  // Straight from a page of the inventory: that one, as its address was.
  const from = (window.history.state as { back?: unknown } | null)?.back;
  if (typeof from === "string" && /^\/inventory(?:[/?]|$)/.test(from)) back.value = from;
});
const choices = computed(() => [{ value: "", label: $t("inventory.settings.forEverybody") }, ...settings.value.customers.map((c) => ({ value: c.id, label: c.name }))]);
</script>

<template>
  <AppPage :title="$t('inventory.title')" :description="$t('inventory.settings.about')" :back="{ to: back, label: $t('inventory.settings.back') }">
    <template v-if="onPolicy && settings.customers.length" #actions>
      <Select :model-value="whose" :options="choices" :aria-label="$t('inventory.settings.whose')" class="w-56 max-w-full" @update:model-value="(c?: string | null) => navigateTo(link(c || null), { replace: true })" />
    </template>
    <Tabs v-model="tab" :tabs="tabs" :aria-label="$t('inventory.settings.tabs.label')" class="mb-5" list-class="!gap-3 !px-0" />
    <form v-if="onPolicy" @submit.prevent="save">
      <PolicyGeneral v-if="tab === 'general'" />
      <PolicyTypes v-else-if="tab === 'types'" />
      <PolicyTags v-else-if="tab === 'tags'" />
      <template v-else-if="tab === 'enrichment'"><PolicyGives from="findings" /><PolicyGives from="engagements" /></template>
      <PolicyImages v-else-if="tab === 'images'" />
      <template v-else>
        <InventoryAccess v-if="!customer" :access="access ?? null" />
        <PolicyKeeps />
      </template>
      <SaveBar :dirty="dirty" :saving="saving" :disabled="!!problem"><span v-if="problem" class="text-sm text-danger">{{ problem.say }}</span></SaveBar>
    </form>
    <AssetFieldList v-else-if="tab === 'fields'" />
    <SourceList v-else />

    <Dialog v-model:open="asking" :title="$t(forGood ? 'inventory.settings.goes.title' : 'inventory.settings.goes.archiveTitle')" size="sm">
      <ul class="list-disc space-y-1 pl-5 text-sm text-ink-2"><li v-for="g in goes" :key="g">{{ g }}</li></ul>
      <p v-if="forGood" class="mt-3 text-sm text-ink-2">{{ $t("inventory.settings.goes.forGood") }}</p>
      <template #footer>
        <Button variant="ghost" @click="reply(false)">{{ $t("app.common.cancel") }}</Button>
        <Button :variant="forGood ? 'danger' : 'primary'" @click="reply(true)">{{ $t(forGood ? "inventory.settings.goes.save" : "app.common.saveChanges") }}</Button>
      </template>
    </Dialog>
    <LeaveDialog :guard="leave" />
  </AppPage>
</template>
