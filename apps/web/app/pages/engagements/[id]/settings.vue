<script setup lang="ts">
import { cleanUpWords, ENGAGEMENT_TYPES, ENGAGEMENT_TYPE_META, MEMBER_ROLES, MEMBER_ROLE_META, type MemberRole } from "@flawtrail/core";
import { Button, DatePicker, Dialog, Icon, Select, Switch, TextField } from "@flawtrail/ui";
import type { TeamRow } from "~/components/engagement/EngTeamEditor.vue";

// The engagement's details (what the report cover and header print), its
// team and their roles, and deleting it when it was a mistake.

const { engagement: e, refresh } = useEngagement();
const { me } = useMe();
const { data: ws, load } = useWorkspace();
await load();
useHead({ title: () => `Settings: ${e.value.code}` });
// The page scrolls inside the app, where the router doesn't look for #theme and #team.
const { hash } = useRoute();
onMounted(() => hash && nextTick(() => document.getElementById(hash.slice(1))?.scrollIntoView()));
const canEdit = computed(() => e.value.access.canManage);
const colleagues = computed(() => (ws.value?.people ?? []).filter((p) => worksForCustomer(p, e.value.customer?.id ?? null)));

// ── Details ──
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
const fromEngagement = () => ({
  title: e.value.title,
  type: e.value.type,
  subtitle: e.value.subtitle,
  versionLabel: e.value.versionLabel,
  startDate: day(e.value.startDate),
  endDate: day(e.value.endDate),
  label: e.value.label,
  language: e.value.language,
  themeId: e.value.theme?.id ?? "none",
  keep: !!e.value.keeps,
  vendorId: e.value.vendor?.id ?? "none",
  aiExcluded: e.value.aiExcluded,
  pluginsExcluded: e.value.pluginsExcluded,
  fields: { ...(e.value.fields as Record<string, unknown>) },
});
const draft = reactive(fromEngagement());
const savedDetails = ref(JSON.stringify(fromEngagement()));
const detailsDirty = computed(() => JSON.stringify(draft) !== savedDetails.value);
watch(
  () => e.value.updatedAt,
  () => {
    if (detailsDirty.value) return;
    Object.assign(draft, fromEngagement());
    savedDetails.value = JSON.stringify(fromEngagement());
  },
);

const typeOptions = ENGAGEMENT_TYPES.map((t) => ({ value: t, label: ENGAGEMENT_TYPE_META[t].label, icon: ENGAGEMENT_TYPE_META[t].icon }));
const { options: languageOptions } = await useLanguages();
const themeOptions = computed(() => [{ value: "none", label: "The default theme" }, ...(ws.value?.themes ?? []).map((t) => ({ value: t.id, label: t.name, description: t.isDefault ? "Default" : undefined }))]);

// Another theme starts with its newest version.
watch(
  () => draft.themeId,
  (id) => (draft.keep = id === (e.value.theme?.id ?? "none") && !!e.value.keeps),
);
/** The version the report stays on, as long as nobody changes that here. */
const pinned = computed(() => (draft.keep ? e.value.keeps : null));
const themeAsks = computed(() => {
  const asks = pinned.value?.asks ?? ws.value?.themes.find((t) => (draft.themeId === "none" ? t.isDefault : t.id === draft.themeId))?.asks ?? [];
  return asks.length ? `Also asks for ${new Intl.ListFormat("en-GB").format(asks)} on every finding.` : undefined;
});

const vendors = ref<{ id: string; name: string }[]>(e.value.vendor ? [e.value.vendor] : []);
onMounted(async () => {
  const r = await $fetch<{ id: string; name: string; archived: boolean }[]>("/api/vendors").catch(() => null);
  if (r) vendors.value = r.filter((v) => !v.archived || v.id === e.value.vendor?.id);
});
const vendorOptions = computed(() => [{ value: "none", label: "In-house team" }, ...vendors.value.map((v) => ({ value: v.id, label: v.name }))]);

// Classification labels come from the report theme.
const labelThemeId = computed(() => (draft.themeId !== "none" ? draft.themeId : (ws.value?.themes.find((t) => t.isDefault)?.id ?? "")));
type ThemeLabels = { key: string; name: string }[];
const { data: theme } = await useFetch(() => `/api/themes/${labelThemeId.value}`, {
  transform: (t: { id: string; name: string; version: { number: number } | null; draft: { labels: ThemeLabels }; published: { labels: ThemeLabels } | null }) => ({ id: t.id, name: t.name, version: t.version?.number ?? 0, labels: (t.published ?? t.draft).labels }),
  default: () => null,
  immediate: !!labelThemeId.value,
});
const keepHelp = computed(() => {
  if (pinned.value) {
    const { name, version, newest } = pinned.value;
    return `The report stays on version ${version} of ${name}. ${newest > version ? `The newest is version ${newest}: turn this off to get it.` : "Turn this off to get new versions again."}`;
  }
  const now = `version ${theme.value?.version} of ${theme.value?.name}`;
  return draft.keep ? `The report stays on ${now}, whatever is published later.` : `The report has ${now}. It gets each new version when that is published.`;
});
const labelOptions = computed(() => {
  const opts = (pinned.value?.labels ?? theme.value?.labels ?? []).map((l) => ({ value: l.key, label: l.name }));
  if (draft.label && !opts.some((o) => o.value === draft.label)) opts.unshift({ value: draft.label, label: `${draft.label.replace(/-/g, " ")} (not in this theme)` });
  return opts;
});

const customFields = computed(() => (ws.value?.fields ?? []).filter((f) => f.entity === "engagement").sort((a, b) => a.order - b.order));
const fieldValue = (key: string) => draft.fields[key];
function setField(key: string, v: unknown) {
  draft.fields = { ...draft.fields, [key]: v === "" ? null : v };
}

const datesWrong = computed(() => !!draft.startDate && !!draft.endDate && draft.endDate < draft.startDate);
const savingDetails = ref(false);
async function saveDetails() {
  if (!draft.title.trim() || datesWrong.value) return;
  savingDetails.value = true;
  try {
    await api(`/api/engagements/${e.value.id}`, {
      method: "PATCH",
      body: {
        title: draft.title,
        type: draft.type,
        subtitle: draft.subtitle,
        versionLabel: draft.versionLabel,
        startDate: draft.startDate || null,
        endDate: draft.endDate || null,
        label: draft.label,
        language: draft.language,
        themeId: draft.themeId === "none" ? null : draft.themeId,
        keep: draft.keep === !!e.value.keeps && draft.themeId === (e.value.theme?.id ?? "none") ? undefined : draft.keep && theme.value ? { themeId: theme.value.id, version: theme.value.version } : null,
        vendorId: draft.vendorId === "none" ? null : draft.vendorId,
        aiExcluded: draft.aiExcluded,
        pluginsExcluded: draft.pluginsExcluded,
        fields: draft.fields,
      },
    });
    savedDetails.value = JSON.stringify(draft);
    toast.success("Details saved");
    await refresh();
  } finally {
    savingDetails.value = false;
  }
}

// ── Team ──
const teamFrom = () => e.value.team.map((m) => ({ ...m, role: m.role as MemberRole }));
const team = ref<TeamRow[]>(teamFrom());
const savedTeam = ref(JSON.stringify(team.value.map((m) => [m.id, m.role])));
const teamDirty = computed(() => JSON.stringify(team.value.map((m) => [m.id, m.role])) !== savedTeam.value);
watch(
  () => e.value.team,
  () => {
    if (teamDirty.value) return;
    team.value = teamFrom();
    savedTeam.value = JSON.stringify(team.value.map((m) => [m.id, m.role]));
  },
);
const agentsInReport = ref(e.value.agentsInReport);
watch(
  () => e.value.agentsInReport,
  (on, before) => agentsInReport.value === before && (agentsInReport.value = on),
);
const reportDirty = computed(() => agentsInReport.value !== e.value.agentsInReport);
const hasAgents = computed(() => team.value.some((m) => m.kind === "agent"));
const noLead = computed(() => !team.value.some((m) => m.role === "lead"));
const savingTeam = ref(false);
async function saveTeam() {
  if (noLead.value) return;
  savingTeam.value = true;
  try {
    const people = teamDirty.value;
    if (people) {
      await api(`/api/engagements/${e.value.id}/team`, { method: "PUT", body: { members: team.value.map((m) => ({ userId: m.id, role: m.role })), known: (JSON.parse(savedTeam.value) as string[][]).map((m) => m.join(":")) } });
      savedTeam.value = JSON.stringify(team.value.map((m) => [m.id, m.role]));
    }
    if (reportDirty.value) await api(`/api/engagements/${e.value.id}`, { method: "PATCH", body: { agentsInReport: agentsInReport.value } });
    toast.success("Team saved", { description: people ? "People taken off the team lost access at once." : undefined });
    await refresh();
  } finally {
    savingTeam.value = false;
  }
}

// ── Old engagements ──
const locking = ref(false);
const keeping = ref(false);
const longDay = (iso: string) => formatDate(iso, { day: "numeric", month: "long", year: "numeric" });
const cleanUp = computed(() => e.value.cleanUp);
const gone = computed(() => cleanUpWords((cleanUp.value?.done?.what ?? []).filter((w) => w !== "remind")).toLowerCase());
const kept = computed(() => (cleanUp.value?.keepUntil && daysFrom(cleanUp.value.keepUntil) >= 0 ? cleanUp.value.keepUntil : null));

// ── Delete ──
const deleteOpen = ref(false);
const confirmCode = ref("");
const deleting = ref(false);
async function destroy() {
  if (confirmCode.value.trim().toUpperCase() !== e.value.code) return;
  deleting.value = true;
  try {
    await api(`/api/engagements/${e.value.id}`, { method: "DELETE" });
    deleteOpen.value = false;
    toast.success(`Deleted ${e.value.code}`);
    await navigateTo("/engagements");
  } finally {
    deleting.value = false;
  }
}
</script>

<template>
  <PageBody width="lg">
    <p v-if="!canEdit && !e.lock.state" class="mb-6 flex items-center gap-2 rounded-md bg-sunken px-3 py-2 text-sm text-muted">
      <Icon name="lock" :size="14" />Only the engagement lead or a security lead can change these settings.
    </p>

    <SettingsSection title="Details" description="The title, dates and classification print on the report's cover and in every page header.">
      <TextField v-model="draft.title" label="Title" :disabled="!canEdit" required />
      <div class="grid gap-3 sm:grid-cols-2">
        <Select v-model="draft.type" label="Type of test" :options="typeOptions" :disabled="!canEdit" />
        <TextField v-model="draft.subtitle" label="Subtitle" placeholder="e.g. API penetration test" :disabled="!canEdit" />
      </div>
      <DatePicker v-model="draft.startDate" v-model:end="draft.endDate" range label="Testing window" :disabled="!canEdit" :error="datesWrong ? 'Ends before it starts.' : null" />
      <div class="grid gap-3 sm:grid-cols-2">
        <Select v-model="draft.vendorId" label="Who tests" :options="vendorOptions" :disabled="!canEdit" />
        <TextField v-model="draft.versionLabel" label="Report version" placeholder="1.0" help="The next delivered version is labelled with this." :disabled="!canEdit" />
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <Select v-model="draft.themeId" label="Report theme" :options="themeOptions" :help="themeAsks" :disabled="!canEdit" />
        <Select v-model="draft.label" label="Classification" :options="labelOptions" :disabled="!canEdit" placeholder="Choose a label" />
      </div>
      <div v-if="pinned || theme?.version" id="theme" class="scroll-mt-24"><Switch v-model="draft.keep" label="Keep this version" :help="keepHelp" :disabled="!canEdit" /></div>
      <Select v-model="draft.language" label="Report language" :options="languageOptions('reports', e.language)" :disabled="!canEdit" class="sm:w-1/2" />
      <Switch v-model="draft.aiExcluded" label="Keep AI out of this engagement" help="Nothing from here is sent to the AI assistant, whatever the classification, and no app that somebody connected can read it. Agents that you put on the team still can." :disabled="!canEdit" />
      <Switch v-model="draft.pluginsExcluded" label="Keep plugins out of this engagement" help="Plugins can't read or change anything in here, and don't hear about it. Scans can only be imported with the formats Flawtrail reads itself." :disabled="!canEdit" />

      <template v-if="customFields.length">
        <div class="mt-2 border-t border-line pt-4">
          <p class="text-xs font-medium text-muted">Organisation fields</p>
        </div>
        <template v-for="f in customFields" :key="f.id">
          <Select v-if="f.type === 'select'" :model-value="(fieldValue(f.key) as string) ?? null" :label="f.label" :help="f.help" :options="f.options.map((o) => ({ value: o, label: o }))" :disabled="!canEdit" @update:model-value="(v) => setField(f.key, v)" />
          <Switch v-else-if="f.type === 'boolean'" :model-value="!!fieldValue(f.key)" :label="f.label" :help="f.help" :disabled="!canEdit" @update:model-value="(v: boolean) => setField(f.key, v)" />
          <DatePicker v-else-if="f.type === 'date'" :model-value="String(fieldValue(f.key) ?? '')"
            :label="f.required ? `${f.label} (required)` : f.label" :help="f.help" :disabled="!canEdit" @update:model-value="setField(f.key, $event ?? '')" />
          <TextField
            v-else
            :model-value="(fieldValue(f.key) as string | number | null) ?? ''"
            :label="f.required ? `${f.label} (required)` : f.label"
            :help="f.help"
            :type="f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : 'text'"
            :disabled="!canEdit"
            @update:model-value="(v) => setField(f.key, f.type === 'number' && v !== '' && v !== null ? Number(v) : v)"
          />
        </template>
      </template>

      <div v-if="canEdit" class="flex flex-wrap items-center justify-end gap-2">
        <span v-if="detailsDirty" class="mr-auto text-xs text-muted">Unsaved changes</span>
        <Button v-if="detailsDirty" variant="ghost" size="sm" @click="Object.assign(draft, fromEngagement())">Discard</Button>
        <Button variant="primary" size="sm" :loading="savingDetails" :disabled="!detailsDirty || !draft.title.trim() || datesWrong" @click="saveDetails">Save details</Button>
      </div>
    </SettingsSection>

    <SettingsSection id="team" title="Team" description="Who works on this engagement. Only the team (and security leads) can open it before delivery.">
      <EngTeamEditor v-model="team" :people="colleagues" :agents="ws?.agents ?? []" :can-edit="canEdit" />
      <Switch v-if="hasAgents || agentsInReport" v-model="agentsInReport" label="List AI agents in the report" help="Listed after the people and marked as AI agents. When this is off, the report names only the people." :disabled="!canEdit" />
      <dl class="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
        <template v-for="r in MEMBER_ROLES" :key="r">
          <dt class="font-medium text-ink-2">{{ MEMBER_ROLE_META[r].label }}</dt>
          <dd class="text-muted">{{ MEMBER_ROLE_META[r].description }}</dd>
        </template>
      </dl>
      <div v-if="canEdit" class="flex flex-wrap items-center justify-end gap-2">
        <span v-if="teamDirty || reportDirty" class="mr-auto text-xs text-muted">Unsaved changes</span>
        <Button v-if="teamDirty || reportDirty" variant="ghost" size="sm" @click="(team = teamFrom()), (agentsInReport = e.agentsInReport)">Discard</Button>
        <Button variant="primary" size="sm" :loading="savingTeam" :disabled="!(teamDirty || reportDirty) || noLead" @click="saveTeam">Save team</Button>
      </div>
    </SettingsSection>

    <EngPdfPassword v-if="e.pdf.mode !== 'never' && !me?.demo" :engagement="e" :can-edit="canEdit" @changed="refresh" />

    <SettingsSection v-if="e.lock.canLock || cleanUp" title="When it is old" description="The report is delivered, and everything that was found is still in here.">
      <div v-if="e.lock.canLock">
        <p class="mb-3 text-sm text-ink-2">Lock it away: everything secret becomes one encrypted file, and only a passphrase opens it again.</p>
        <Button variant="secondary" icon="lock-keyhole" @click="locking = true">Lock away…</Button>
      </div>
      <div v-if="cleanUp" class="text-sm text-ink-2" :class="e.lock.canLock && 'border-t border-line pt-4'">
        <p v-if="cleanUp.next">{{ cleanUpSentence(cleanUp.next, e.deliveredAt) }}</p>
        <p v-if="cleanUp.done && gone" class="mt-1">Deleted already, on {{ longDay(cleanUp.done.at) }}: {{ gone }}.</p>
        <p v-if="kept" class="mt-1 [overflow-wrap:anywhere]">Kept until {{ longDay(kept) }}: {{ cleanUp.keepReason }}</p>
        <Button v-if="cleanUp.canKeep && (cleanUp.next || kept)" variant="secondary" size="sm" class="mt-3" @click="keeping = true">{{ kept ? "Change that" : "Keep it longer" }}</Button>
      </div>
    </SettingsSection>
    <EngLockDialog v-model:open="locking" :engagement="e" @locked="refresh()" />
    <EngKeepDialog v-model:open="keeping" :engagement="{ id: e.id, code: e.code, keepUntil: cleanUp?.keepUntil ?? null, keepReason: cleanUp?.keepReason ?? '' }" @saved="refresh()" />

    <SettingsSection v-if="canEdit" title="Delete engagement" description="For mistakes only. An engagement whose findings were released can't be deleted: close or cancel it instead.">
      <div>
        <Button variant="secondary" icon="trash-2" class="text-danger" @click="(confirmCode = ''), (deleteOpen = true)">Delete {{ e.code }}</Button>
      </div>
    </SettingsSection>

    <Dialog v-model:open="deleteOpen" :title="`Delete ${e.code}?`" description="Its findings, evidence, scope, checklists, journal and report go with it. This can't be undone." size="sm">
      <form class="flex flex-col gap-3" @submit.prevent="destroy">
        <TextField v-model="confirmCode" :label="`Type ${e.code} to confirm`" autofocus autocomplete="off" input-class="font-mono" />
      </form>
      <template #footer>
        <Button variant="ghost" @click="deleteOpen = false">Keep it</Button>
        <Button variant="danger" :loading="deleting" :disabled="confirmCode.trim().toUpperCase() !== e.code" @click="destroy">Delete engagement</Button>
      </template>
    </Dialog>
  </PageBody>
</template>
