<script setup lang="ts">
import { MEMBER_ROLES, MEMBER_ROLE_META, type MemberRole } from "@flawtrail/core";
import { Button, Icon, Select } from "@flawtrail/ui";

// Who is on an engagement, and as what. Whoever shows this saves it.
export interface TeamRow { id: string; name: string; title: string; kind: string; vendor: string | null; role: MemberRole }
type Choice = Omit<TeamRow, "kind" | "role"> & { /** A heading in the list. */ group?: string; /** Instead of their title. */ note?: string };

const props = defineProps<{
  people: Choice[];
  agents?: { id: string; name: string }[];
  canEdit: boolean;
  /** What to watch out for with somebody on the team. */
  warning?: (m: TeamRow) => string;
}>();
const team = defineModel<TeamRow[]>({ required: true });

const humanRoles = MEMBER_ROLES.filter((r) => r !== "agent").map((r) => ({ value: r, label: MEMBER_ROLE_META[r].label, description: MEMBER_ROLE_META[r].description }));
const free = <T extends { id: string }>(all: T[]) => all.filter((p) => !team.value.some((m) => m.id === p.id));
const personOptions = computed(() => free(props.people).map((p) => ({ value: p.id, label: p.name, group: p.group, description: p.note ?? [p.title, p.vendor].filter(Boolean).join(", ") })));
const agentOptions = computed(() => free(props.agents ?? []).map((a) => ({ value: a.id, label: a.name })));
const noLead = computed(() => !team.value.some((m) => m.role === "lead"));

// Both lists are only for adding, so they are empty again after a choice.
const person = ref<string | null>(null);
const agent = ref<string | null>(null);
watch(person, (id) => {
  const p = props.people.find((x) => x.id === id);
  if (!p) return;
  team.value = [...team.value, { id: p.id, name: p.name, title: p.title, kind: "human", vendor: p.vendor, role: noLead.value ? "lead" : "tester" }];
  nextTick(() => (person.value = null));
});
watch(agent, (id) => {
  const a = props.agents?.find((x) => x.id === id);
  if (!a) return;
  team.value = [...team.value, { id: a.id, name: a.name, title: "", kind: "agent", vendor: null, role: "agent" }];
  nextTick(() => (agent.value = null));
});
const change = (id: string, role: MemberRole) => (team.value = team.value.map((m) => (m.id === id ? { ...m, role } : m)));
</script>

<template>
  <div class="flex flex-col gap-3">
    <ul v-if="team.length" class="flex flex-col divide-y divide-line rounded-md border border-line">
      <li v-for="m in team" :key="m.id" class="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 sm:flex-nowrap">
        <PersonAvatar :person="m" :size="28" />
        <div class="min-w-0 flex-1">
          <p class="text-sm font-semibold text-ink [overflow-wrap:anywhere]">{{ m.name }}</p>
          <p class="text-xs text-muted [overflow-wrap:anywhere]">{{ m.kind === "agent" ? "AI agent. Its findings arrive in triage." : [m.title, m.vendor].filter(Boolean).join(", ") || "No title" }}</p>
          <p v-if="warning?.(m)" class="mt-0.5 flex items-start gap-1 text-xs text-warning [overflow-wrap:anywhere]"><Icon name="triangle-alert" :size="12" class="mt-0.5 shrink-0" />{{ warning(m) }}</p>
        </div>
        <Select v-if="m.kind !== 'agent' && canEdit" :model-value="m.role" :options="humanRoles" size="xs" class="w-full max-sm:order-last sm:w-36" :aria-label="`Role of ${m.name}`" @update:model-value="(r) => r && change(m.id, r)" />
        <span v-else class="w-full text-xs text-muted max-sm:order-last sm:w-36 sm:px-2">{{ MEMBER_ROLE_META[m.role]?.label ?? m.role }}</span>
        <Button v-if="canEdit" variant="ghost" size="sm" icon="x" square class="max-sm:size-9" :aria-label="`Take ${m.name} off the team`" @click="team = team.filter((x) => x.id !== m.id)" />
      </li>
    </ul>
    <p v-if="noLead" class="text-sm text-danger">Choose a lead: someone has to run the engagement and deliver the report.</p>
    <div v-if="canEdit" :class="['grid gap-3', agents?.length && 'sm:grid-cols-2']">
      <Select v-model="person" :options="personOptions" placeholder="Add a person" aria-label="Add a person to the team" />
      <Select v-if="agentOptions.length" v-model="agent" :options="agentOptions" placeholder="Add an agent" aria-label="Add an agent to the team" />
    </div>
  </div>
</template>
