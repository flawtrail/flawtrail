<script setup lang="ts">
import { OPEN_ENGAGEMENTS } from "@flawtrail/core";
import type { InternalApi } from "nitropack/types";

// Makes an API key for an agent in one go, and the agent too when there is none
// yet: what it can do, where it works and for how long.

type Agent = InternalApi["/api/agents"]["get"][number];
type Options = InternalApi["/api/agents/options"]["get"];
type Key = InternalApi["/api/agents/:id/tokens"]["post"];

const props = defineProps<{
  /** Null: the agent is made too. */
  agent: Agent | null;
  options: Options | null;
  /** The address it is used at. */
  origin: string;
}>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ made: [] }>();

const { user: me } = useMe();
const form = reactive({ agentName: "", ownerId: "", name: "", expires: "90" });
const choice = ref(noChoice());
const busy = ref(false);
const made = ref<{ agent: string; key: Key } | null>(null);

/** What the agent is on already comes first. */
const own = computed(() => (props.agent?.engagements ?? []).filter((e) => (OPEN_ENGAGEMENTS as readonly string[]).includes(e.status)));
const engagements = computed((): KeyEngagement[] | null => {
  const more = props.options?.engagements;
  const on = own.value.map((e) => ({ ...more?.find((m) => m.id === e.id), id: e.id, code: e.code, title: e.title, onTeam: true }));
  return more ? [...on, ...more.filter((e) => !on.some((o) => o.id === e.id))] : on.length ? on : null;
});

watch(open, (now) => {
  // The secret is dropped from memory as soon as the dialog closes.
  made.value = null;
  if (!now) return;
  const n = props.agent?.tokens.length ?? 0;
  Object.assign(form, { agentName: "", ownerId: me.value?.id ?? "", name: props.agent && n ? `${props.agent.name} ${n + 1}` : $t("settings.keys.first"), expires: "90" });
  choice.value = { ...noChoice(), rights: usualRights(), picked: own.value.map((e) => e.id) };
});

const owner = computed(() => (props.agent ? props.agent.owner : (props.options?.people.find((p) => p.id === form.ownerId) ?? null)));
const cantCreate = computed(() => {
  if (props.options && !props.options.plans) return $t("settings.keys.youMayNotPlan");
  if (!owner.value) return $t("settings.keys.nobodyLeads");
  if (!owner.value.plans) return $t("settings.keys.leaderMayNotPlan", { name: owner.value.name });
  return owner.value.reachesMore ? $t("settings.keys.leaderReachesMore", { name: owner.value.name }) : "";
});
const cantDesign = computed(() => {
  if (props.options && !props.options.designs) return $t("settings.keys.youMayNotDesign");
  return owner.value?.consultant ? $t("settings.keys.notForConsultancies", { name: owner.value.name }) : "";
});
const cantInventory = computed(() => {
  const there = props.options?.inventories;
  const consultant = owner.value?.consultant ? $t("settings.keys.noInventoryForConsultancies", { name: owner.value.name }) : "";
  return { inventory: there && !there.add ? $t("settings.keys.youMayNotAdd") : consultant, inventory_read: there && !there.read ? $t("settings.keys.youMayNotReadInventory") : consultant };
});
const cantAll = computed(() => (!owner.value?.isActive ? $t("settings.keys.allNeedsOwner") : owner.value.mayFollow ? "" : $t("settings.keys.allNotYours", { name: owner.value.name })));
const rights = computed(() => choice.value.rights.filter((r) => (r !== "engagements" || !cantCreate.value) && (r !== "themes" || !cantDesign.value) && ((r !== "inventory" && r !== "inventory_read") || !cantInventory.value[r])));
const inventories = computed(() => pickedInventories({ rights: rights.value, inventories: choice.value.inventories }, props.options?.inventories ?? null));
const picked = computed(() => (engagements.value ?? []).filter((e) => choice.value.picked.includes(e.id)));

/** Why it can't be made yet. */
const missing = computed(() => {
  if (props.agent ? !form.name.trim() : !form.agentName.trim()) return $t("settings.keys.needsName");
  if (usesInventory(rights.value) && !inventories.value.length) return $t("settings.keys.needsInventory");
  if (choice.value.all) return cantAll.value;
  return picked.value.length || worksWithout(rights.value) ? "" : $t("settings.keys.needsEngagement");
});
async function make() {
  if (missing.value || busy.value) return;
  busy.value = true;
  const body = newKeyBody(form.name, { rights: rights.value, all: choice.value.all, picked: picked.value.map((e) => e.id), inventories: inventories.value }, form.expires);
  try {
    if (props.agent) made.value = { agent: props.agent.name, key: await api<Key>(`/api/agents/${props.agent.id}/tokens`, { method: "POST", body }) };
    else {
      const a = await api<{ name: string; token: Key }>("/api/agents", { method: "POST", body: { name: form.agentName.trim(), ownerId: form.ownerId, token: body } });
      made.value = { agent: a.name, key: a.token };
    }
    emit("made");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="made ? $t('settings.keys.copyNow') : agent ? $t('settings.keys.newFor', { agent: agent.name }) : $t('settings.keys.newAgent')" size="lg" :stay="!!made">
    <form v-if="!made" class="flex flex-col gap-5" @submit.prevent="make">
      <div class="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        <template v-if="agent">
          <TextField v-model="form.name" :label="$t('app.common.name')" :help="$t('settings.keys.nameHelp')" autofocus required :maxlength="80" />
          <Select v-model="form.expires" :label="$t('settings.keys.expires')" :options="keyExpiry()" :help="$t('settings.keys.expiresHelp')" />
        </template>
        <template v-else>
          <TextField v-model="form.agentName" :label="$t('app.common.name')" :placeholder="$t('settings.keys.agentExample')" :help="$t('settings.keys.agentHelp')" autofocus required :maxlength="120" />
          <Select v-model="form.ownerId" :label="$t('settings.keys.owner')" :options="(options?.people ?? []).map((p) => ({ label: p.name, value: p.id, description: p.title || undefined }))" :help="$t('settings.keys.ownerHelp')" />
        </template>
      </div>
      <KeyChoices v-model="choice" :owner="owner?.name" :engagements="engagements" :cant-create="cantCreate" :cant-design="cantDesign" :inventories="options?.inventories ?? null" :cant-inventory="cantInventory" :cant-all="cantAll" />
      <div v-if="!agent" class="grid gap-x-5 sm:grid-cols-2">
        <Select v-model="form.expires" :label="$t('settings.keys.keyExpires')" :options="keyExpiry()" :help="$t('settings.keys.expiresHelp')" />
      </div>
      <!-- Enter in a field makes it too. -->
      <button type="submit" class="hidden" tabindex="-1" aria-hidden="true" />
    </form>
    <KeyMade v-else :secret="made.key.secret" :rights="made.key.rights" :expires-at="made.key.expiresAt" :agent="{ name: made.agent, owner: owner?.name ?? '' }" :all="made.key.reach === 'owner'" :codes="picked.map((e) => e.code)" :inventories="inventoriesFrom(made.key.inventoryOf, options?.inventories ?? null)" :origin="origin" />

    <template #footer>
      <template v-if="!made">
        <p v-if="missing" class="mr-auto text-xs text-muted">{{ choice.all && cantAll === missing ? "" : missing }}</p>
        <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
        <Button variant="primary" :loading="busy" :disabled="!!missing" @click="make">{{ agent ? $t("settings.keys.create") : $t("settings.keys.createAgent") }}</Button>
      </template>
      <Button v-else variant="primary" @click="open = false">{{ $t("app.common.done") }}</Button>
    </template>
  </Dialog>
</template>
