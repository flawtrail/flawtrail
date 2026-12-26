<script setup lang="ts">
import { Button, Dialog, Segmented, Select, type SelectOption } from "@flawtrail/ui";
import type { PickableFinding } from "~/components/engagement/EngFindingPicker.vue";
import type { InboxDetail } from "~/components/inbox/InboxPreview.vue";

// Where a report belongs: the engagement that numbers and delivers it, and
// the system whose owners get it to fix. Several at once go to the same place.

const props = defineProps<{ items: { id: string; title: string }[]; guess: Pick<InboxDetail, "suggestion" | "system"> | null }>();
const open = defineModel<boolean>("open", { default: false });
/** After each run, also when only some of them went through. */
const emit = defineEmits<{ accepted: [ids: string[]] }>();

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
  return [{ value: "none", label: "No system yet" }, ...own.map((s) => option(s)), ...others.map((s) => option(s, engagement.value ? "Joins the engagement" : undefined))];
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
  try {
    for (const item of props.items) {
      const body = { engagementId: engagementId.value, systemId: systemId.value === "none" ? null : systemId.value, into: as.value === "existing" ? into.value!.id : null };
      done.push(await api<{ id: string; ref: string | null }>(`/api/inbox/${item.id}/accept`, { method: "POST", quiet: true, body }));
      ids.push(item.id);
    }
    open.value = false;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
  if (!done.length) return;
  const first = done[0]!;
  const action = { label: "Open", onClick: () => navigateTo(done.length === 1 ? `/findings/${first.id}` : `/engagements/${engagementId.value}/findings`) };
  if (as.value === "existing") toast.success(`Added to ${into.value?.ref ?? "the finding"}`, { description: "Its targets, evidence and references are there now.", action });
  else if (done.length === 1) toast.success(`Accepted as ${first.ref}`, { description: "It is a draft under Findings now.", action });
  else toast.success(`Accepted ${done.length} reports`, { description: `They are drafts in ${engagement.value?.code} now.`, action });
  emit("accepted", ids);
}
</script>

<template>
  <Dialog v-model:open="open" :title="items.length === 1 ? 'Accept this report' : `Accept ${items.length} reports`" :description="items.length === 1 ? items[0]!.title : 'They all go to the same place.'" size="md">
    <div v-if="engagements && !engagements.length" class="flex flex-col items-start gap-3 text-sm text-ink-2">
      <p>A finding belongs to an engagement: that is where it gets its number, its review and its report. There is no open one you can put it in.</p>
      <LinkButton v-if="can('engagements.manage')" to="/engagements?new=1" variant="secondary" icon="plus">New engagement</LinkButton>
      <p v-else>Ask a security lead to plan one.</p>
    </div>
    <form v-else id="accept-report" class="flex flex-col gap-4" @submit.prevent="accept" @keydown.ctrl.enter.prevent="accept" @keydown.meta.enter.prevent="accept">
      <div class="flex flex-col gap-1.5">
        <Select v-model="engagementId" label="Engagement" :options="engagementOptions" :placeholder="engagements ? 'Choose where it belongs' : 'Loading'" :disabled="!engagements" />
        <p v-if="can('engagements.manage')" class="sk-help">None of these? <NuxtLink to="/engagements?new=1" class="text-accent hover:underline">Plan a new engagement</NuxtLink>, then come back. The report waits here.</p>
      </div>
      <Segmented v-if="items.length === 1" v-model="as" full :options="[{ value: 'new', label: 'As a new finding' }, { value: 'existing', label: 'Add to one that is there' }]" />
      <Select v-if="as === 'new'" v-model="systemId" label="System" :options="systemOptions" :help="systemId === 'none' ? 'Until it has a system, no owner gets it to fix. You can choose one later.' : undefined" />
      <template v-else-if="engagement">
        <div v-if="into" class="flex items-center gap-2.5 rounded-md border border-line px-3 py-2 text-sm">
          <SeverityBadge :severity="into.severity" variant="square" />
          <RefTag :value="into.ref" />
          <span class="min-w-0 flex-1 truncate text-ink">{{ into.title }}</span>
          <Button size="xs" variant="ghost" @click="into = null">Change</Button>
        </div>
        <EngFindingPicker v-else-if="candidates" :findings="candidates" placeholder="Search by title or ID" empty="No finding here to add it to." @pick="(id) => (into = candidates!.find((c) => c.id === id) ?? null)" />
        <p v-if="into" class="sk-help">Its targets, evidence and references move there. The write-up stays with the report.</p>
      </template>
      <p v-else class="sk-help">Choose the engagement first.</p>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button v-if="!engagements || engagements.length" type="submit" form="accept-report" variant="primary" :loading="saving" :disabled="!ready">{{ as === "existing" ? "Add to the finding" : items.length === 1 ? "Accept" : `Accept ${items.length}` }}</Button>
    </template>
  </Dialog>
</template>
