<script lang="ts">
import type { OwnerRole } from "@flawtrail/core";
import type { Party } from "~/utils/parties";

export interface PickedOwner extends Party {
  role: OwnerRole;
}
</script>

<script setup lang="ts">
import { OWNER_ROLES, OWNER_ROLE_META } from "@flawtrail/core";
import { Button, Icon, Segmented } from "@flawtrail/ui";
import type { FoundParty } from "~/utils/parties";

// Who looks after a system: people and groups. An owner decides and can accept
// risk; somebody technical fixes and asks for retests. The first one added is the owner.

const props = defineProps<{ /** Only people of this customer, or "own". */ customer?: string; /** Who owns it stays as it is. */ technicalOnly?: boolean }>();
const model = defineModel<PickedOwner[]>({ required: true });

function add({ kind, id, name, title, hint }: FoundParty) {
  const role = props.technicalOnly || model.value.some((o) => o.role === "owner") ? "technical" : "owner";
  model.value = [...model.value, { kind, id, name, title: kind === "group" ? hint : title, role }];
}
const remove = (o: PickedOwner) => (model.value = model.value.filter((x) => partyKey(x) !== partyKey(o)));
const setRole = (o: PickedOwner, role: OwnerRole) => (model.value = model.value.map((x) => (partyKey(x) === partyKey(o) ? { ...x, role } : x)));
const fixed = (o: PickedOwner) => props.technicalOnly && o.role === "owner";
const roleOptions = OWNER_ROLES.map((r) => ({ label: OWNER_ROLE_META[r].label, value: r, title: OWNER_ROLE_META[r].description }));
</script>

<template>
  <div class="flex flex-col gap-2">
    <ul v-if="model.length" class="divide-y divide-line rounded-md border border-line">
      <li v-for="o in model" :key="partyKey(o)" class="flex min-h-11 items-center gap-2.5 px-2.5 py-1.5">
        <PersonAvatar :person="o" :size="22" />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-sm text-ink">{{ o.name }}</span>
          <span v-if="o.title || o.kind === 'group'" class="block truncate text-xs text-muted">{{ o.title || "Group" }}</span>
        </span>
        <span v-if="technicalOnly" class="text-xs text-muted">{{ OWNER_ROLE_META[o.role].label }}</span>
        <Segmented v-else :model-value="o.role" :aria-label="`Role of ${o.name}`" :options="roleOptions" size="xs" @update:model-value="(v) => v && setRole(o, v)" />
        <Button v-if="!fixed(o)" size="xs" variant="ghost" square icon="x" :aria-label="`Remove ${o.name}`" @click="remove(o)" />
        <span v-else class="size-6 shrink-0" aria-hidden="true" />
      </li>
    </ul>
    <PartySearch :label="technicalOnly ? 'Add a technical contact' : 'Add an owner'" placeholder="Add a person or a group" :customer="customer" :except="model" @pick="add" />
    <p v-if="!technicalOnly && model.length && (!customer || customer === OWN_CUSTOMER) && !model.some((o) => o.role === 'owner')" class="flex items-center gap-1.5 text-xs text-warning">
      <Icon name="triangle-alert" :size="13" />Without an owner, nobody can accept risks on this system.
    </p>
  </div>
</template>
