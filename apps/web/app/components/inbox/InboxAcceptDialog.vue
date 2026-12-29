<script setup lang="ts">
import { Button, Dialog, Segmented, Select, type SelectOption } from "@flawtrail/ui";
import type { PickableFinding } from "~/components/engagement/EngFindingPicker.vue";
import type { InboxDetail } from "~/components/inbox/InboxPreview.vue";

// Where a report belongs: the engagement that numbers and delivers it, and
// the system whose owners get it to fix. Several at once go to the same place.

const props = defineProps<{ items: { id: string; title: string; revision: number }[]; guess: Pick<InboxDetail, "suggestion" | "system"> | null }>();
const open = defineModel<boolean>("open", { default: false });
/** After each run, also when only some of them went through. `changed`: these were changed after they were opened, and still wait. */
const emit = defineEmits<{ accepted: [ids: string[]]; changed: [ids: string[]] }>();

interface Engagement { id: string; code: string; title: string; systems: { id: string; key: string; name: string }[]; customer: { id: string } | null }
const engagements = ref<Engagement[] | null>(null);
const { data: ws, load } = useWorkspace();
const { can } = useMe();

const engagementId = ref<string | null>(null);
const systemId = ref("none");
const as = ref<"new" | "existing">("new");
const into = ref<PickableFinding | null>(null);
const candidates = ref<PickableFinding[] | null>(null);
const saving = ref(false);
const error = ref("");

watch(open, async (o) => {
  if (!o) return;
  as.value = "new";
  into.value = null;
  error.value = "";
  engagementId.value = props.guess?.suggestion?.engagement?.id ?? null;
  systemId.value = props.guess?.system?.id ?? props.guess?.suggestion?.system?.id ?? "none";
  try {
    const [r] = await Promise.all([$fetch<{ items: Engagement[] }>("/api/engagements", { query: { for: "sorting" } }), load()]);
    engagements.value = r.items;
    if (r.items.length === 1) engagementId.value ??= r.items[0]!.id;
  } catch (e) {
    error.value = errorMessage(e);
  }
});

const engagement = computed(() => engagements.value?.find((e) => e.id === engagementId.value) ?? null);
const engagementOptions = computed(() => (engagements.value ?? []).map((e) => ({ value: e.id, label: `${e.code}  ${e.title}` })));
const systemOptions = computed<SelectOption[]>(() => {
  const own = engagement.value?.systems ?? [];
  const others = (ws.value?.systems ?? []).filter((s) => !own.some((o) => o.id === s.id) && (!engagement.value || s.customerId === (engagement.value.customer?.id ?? null)));
  const option = (s: { id: string; key: string; name: string }, description?: string) => ({ value: s.id, label: `${s.key}  ${s.name}`, description });
  return [{ value: "none", label: "No system yet" }, ...own.map((s) => option(s)), ...others.map((s) => option(s, engagement.value ? "Added to the engagement" : undefined))];
});

watch([as, engagementId], async ([how, id]) => {
  into.value = null;
  candidates.value = null;
  if (how !== "existing" || !id) return;
  try {
    const r = await $fetch<{ items: (PickableFinding & { releasedAt: string | null })[] }>(`/api/engagements/${id}/findings`);
    if (engagementId.value === id) candidates.value = r.items.filter((f) => f.state !== "dismissed" && !f.releasedAt);
  } catch (e) {
    error.value = errorMessage(e);
  }
});

const ready = computed(() => !!engagement.value && (as.value === "new" || !!into.value));
async function accept() {
  if (!ready.value || saving.value) return;
  saving.value = true;
  error.value = "";
  const done: { id: string; ref: string | null }[] = [];
  const ids: string[] = [];
  const unread: string[] = [];
  try {
    for (const item of props.items) {
      const body = { engagementId: engagementId.value, systemId: systemId.value === "none" ? null : systemId.value, into: as.value === "existing" ? into.value!.id : null, revision: item.revision };
      try {
        done.push(await api<{ id: string; ref: string | null }>(`/api/inbox/${item.id}/accept`, { method: "POST", quiet: true, body }));
        ids.push(item.id);
      } catch (e) {
        if (unreadSince(e) === null) throw e;
        unread.push(item.id);
      }
    }
    open.value = false;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
  if (unread.length) emit("changed", unread);
  if (!done.length) return;
  const first = done[0]!;
  const action = { label: "Open", onClick: () => navigateTo(done.length === 1 ? `/findings/${first.id}` : `/engagements/${engagementId.value}/findings`) };
  if (as.value === "existing") toast.success(`Added to ${into.value?.ref ?? "the finding"}`, { description: "Its targets, evidence and references were added to the finding.", action });
  else if (done.length === 1) toast.success(`Accepted as ${first.ref}`, { description: "It is now a draft finding.", action });
  else toast.success(`Accepted ${done.length} reports`, { description: `They are now draft findings in ${engagement.value?.code}.`, action });
  if (!unread.length) emit("accepted", ids);
}
</script>

<template>
  <Dialog v-model:open="open" :title="items.length === 1 ? 'Accept this report' : `Accept ${items.length} reports`" :description="items.length === 1 ? items[0]!.title : 'They are all added to the same engagement.'" size="md">
    <div v-if="engagements && !engagements.length" class="flex flex-col items-start gap-3 text-sm text-ink-2">
      <p>Findings must belong to an engagement, and you don't have access to any open ones.</p>
      <LinkButton v-if="can('engagements.manage')" to="/engagements?new=1" variant="secondary" icon="plus">New engagement</LinkButton>
      <p v-else>Ask a security lead to create one.</p>
    </div>
    <form v-else id="accept-report" class="flex flex-col gap-4" @submit.prevent="accept" @keydown.ctrl.enter.prevent="accept" @keydown.meta.enter.prevent="accept">
      <div class="flex flex-col gap-1.5">
        <Select v-model="engagementId" label="Engagement" :options="engagementOptions" :placeholder="engagements ? 'Choose an engagement' : 'Loading'" :disabled="!engagements" />
        <p v-if="can('engagements.manage')" class="sk-help">Not listed? <NuxtLink to="/engagements?new=1" class="sk-link">Create an engagement</NuxtLink> first. The report stays in the inbox.</p>
      </div>
      <Segmented v-if="items.length === 1" v-model="as" full aria-label="Accept it" :options="[{ value: 'new', label: 'As a new finding' }, { value: 'existing', label: 'Add to existing finding' }]" />
      <Select v-if="as === 'new'" v-model="systemId" label="System" :options="systemOptions" :help="systemId === 'none' ? 'Without a system, no owner is asked to fix it. You can choose one later.' : undefined" />
      <template v-else-if="engagement">
        <div v-if="into" class="flex items-center gap-2.5 rounded-md border border-line px-3 py-2 text-sm">
          <SeverityBadge :severity="into.severity" variant="square" />
          <RefTag :value="into.ref" />
          <span class="min-w-0 flex-1 truncate text-ink">{{ into.title }}</span>
          <Button size="xs" variant="ghost" @click="into = null">Change</Button>
        </div>
        <EngFindingPicker v-else-if="candidates" :findings="candidates" placeholder="Search by title or ID" empty="No findings in this engagement." @pick="(id) => (into = candidates!.find((c) => c.id === id) ?? null)" />
        <p v-if="into" class="sk-help">Adds the targets, evidence and references to the finding. The report's text isn't copied.</p>
      </template>
      <p v-else class="sk-help">Choose an engagement first.</p>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button v-if="!engagements || engagements.length" type="submit" form="accept-report" variant="primary" :loading="saving" :disabled="!ready">{{ as === "existing" ? "Add to finding" : items.length === 1 ? "Accept" : `Accept ${items.length}` }}</Button>
    </template>
  </Dialog>
</template>
