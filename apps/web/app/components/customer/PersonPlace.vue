<script lang="ts">
export interface Place {
  /** "" for your own organisation, "v:<id>" for a consultancy, "c:<id>" for a customer. */
  at: string;
  some: boolean;
  worksFor: string[];
}
/** As the API wants it. */
export const placeBody = (p: Place) => ({
  vendorId: p.at.startsWith("v:") ? p.at.slice(2) : null,
  customerId: p.at.startsWith("c:") ? p.at.slice(2) : null,
  someCustomers: !p.at.startsWith("c:") && p.some,
  worksFor: !p.at.startsWith("c:") && p.some ? [...p.worksFor].sort() : [],
});
</script>

<script setup lang="ts">
import { Checkbox, Segmented, Select } from "@flawtrail/ui";

// Where somebody works, and for which customers. At a customer they see only
// what was delivered there. A colleague or consultant works for everyone, or
// only for the customers chosen here and then sees nothing of the others.

const props = defineProps<{ vendors: { id: string; name: string }[]; customers: { id: string; name: string }[]; /** What of their role falls away with only some customers. */ everywhere?: string[]; help?: string }>();
const place = defineModel<Place>({ required: true });
const { ownName } = useCustomers();

const options = computed(() => [
  { label: ownName.value, value: "own", description: "Your own organisation" },
  ...props.vendors.map((v) => ({ label: v.name, value: `v:${v.id}`, group: "Consultancies" })),
  ...props.customers.map((c) => ({ label: c.name, value: `c:${c.id}`, group: "Customers" })),
]);
const atCustomer = computed(() => place.value.at.startsWith("c:"));
const set = (change: Partial<Place>) => (place.value = { ...place.value, ...change });
const toggle = (id: string, on: boolean) => set({ worksFor: on ? [...place.value.worksFor, id] : place.value.worksFor.filter((x) => x !== id) });
</script>

<template>
  <div class="flex flex-col gap-4">
    <Select :model-value="place.at || 'own'" label="Works at" :options="options" :help="atCustomer ? 'They only see what is delivered to this customer.' : help" @update:model-value="(v) => v && set({ at: v === 'own' ? '' : v })" />
    <fieldset v-if="customers.length && !atCustomer" class="flex flex-col gap-2">
      <legend class="sk-label mb-1.5">Customer access</legend>
      <Segmented
        :model-value="place.some ? 'some' : 'all'"
        aria-label="Customer access"
        :options="[
          { label: 'All customers', value: 'all' },
          { label: 'Selected customers', value: 'some' },
        ]"
        @update:model-value="(v) => set({ some: v === 'some' })"
      />
      <template v-if="place.some">
        <div class="sk-scroll mt-1 flex max-h-48 flex-col gap-2 overflow-y-auto rounded-md border border-line p-3">
          <Checkbox v-for="c in customers" :key="c.id" :model-value="place.worksFor.includes(c.id)" :label="c.name" @update:model-value="(v: boolean) => toggle(c.id, v)" />
        </div>
        <p class="sk-help">
          {{ place.worksFor.length ? "They can't see your other customers or your own organisation's engagements." : "Select at least one customer, or they won't see anything." }}
          <template v-if="everywhere?.length"> Permissions from their role that they don't get, because they apply to all customers: {{ everywhere.map((e) => e.charAt(0).toLowerCase() + e.slice(1)).join("; ") }}.</template>
        </p>
      </template>
    </fieldset>
  </div>
</template>
