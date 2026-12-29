<script setup lang="ts">
import { Button, Dialog, Icon, Select, toast } from "@flawtrail/ui";

// Give systems and engagements to a customer, or take them back. A system takes
// the engagements it was tested in along, and those their other systems, so the
// whole list is shown before anything moves: from then on that customer's
// people see all that was delivered of it.

interface Move { systems: { id: string; key: string; name: string }[]; engagements: { id: string; code: string; title: string; status: string }[]; shutOut: string[] }
const props = defineProps<{
  /** The customer to move to (from its page), or nothing to choose one. */
  to?: string;
  /** What to move, or nothing to choose it. */
  system?: { id: string; key: string; name: string; customerId: string | null };
}>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ moved: [] }>();

const { data: ws, load } = useWorkspace();
const { list, choices, ownName } = useCustomers();
const target = ref("");
const systemIds = ref<string[]>([]);
const engagementIds = ref<string[]>([]);
const engagements = ref<{ id: string; code: string; title: string; customerId: string | null }[]>([]);
const plan = ref<Move | null>(null);
const busy = ref(false);
const error = ref("");

watch(open, async (o) => {
  if (!o) return;
  target.value = props.to ?? "";
  systemIds.value = props.system ? [props.system.id] : [];
  engagementIds.value = [];
  plan.value = null;
  error.value = "";
  const [names, all] = await Promise.all([props.system ? null : $fetch("/api/filters").catch(() => null), load().catch(() => null)]);
  if ((!names && !props.system) || !all) error.value = `Couldn't load the ${props.system ? "customers" : "systems and engagements"}. Close this and try again.`;
  engagements.value = names?.engagements ?? [];
});

const to = computed(() => customerId(target.value));
const toName = computed(() => (to.value ? (list.value.find((c) => c.id === to.value)?.name ?? "the customer") : ownName.value));
const targets = computed(() => choices.value.filter((c) => customerId(c.value) !== (props.system?.customerId ?? null)));
const from = (id: string | null) => (id ? (list.value.find((c) => c.id === id)?.name ?? "") : ownName.value);
const systems = computed(() => (ws.value?.systems ?? []).filter((s) => s.customerId !== to.value));
const engagementChoices = computed(() => engagements.value.filter((e) => e.customerId !== to.value).map((e) => ({ id: e.id, key: e.code, name: e.title })));
const chosen = computed(() => systemIds.value.length + engagementIds.value.length > 0);
const alsoSystems = computed(() => plan.value?.systems.filter((s) => !systemIds.value.includes(s.id)).length ?? 0);
const alsoEngagements = computed(() => plan.value?.engagements.filter((e) => !engagementIds.value.includes(e.id)).length ?? 0);
const delivered = computed(() => plan.value?.engagements.filter((e) => ["delivered", "closed"].includes(e.status)).length ?? 0);

async function send(confirm?: string[]) {
  busy.value = true;
  error.value = "";
  try {
    return await api<Move>("/api/customers/move", { method: "POST", quiet: true, body: { to: to.value, systemIds: systemIds.value, engagementIds: engagementIds.value, confirm } });
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
async function look() {
  plan.value = (await send()) ?? null;
}
async function move() {
  const p = plan.value!;
  if (!(await send([...p.systems, ...p.engagements].map((x) => x.id)))) return;
  open.value = false;
  toast.success(`Moved to ${toName.value}`, { description: [p.systems.length && plural(p.systems.length, "system"), p.engagements.length && plural(p.engagements.length, "engagement")].filter(Boolean).join(" and ") });
  await load(true);
  emit("moved");
}
</script>

<template>
  <Dialog v-model:open="open" :title="props.to ? `Move to ${toName}` : `Move ${system?.key ?? ''}`" size="lg">
    <div v-if="!plan" class="flex flex-col gap-4">
      <p class="text-sm text-ink-2">
        {{ props.to ? "Choose what to move to this customer. An engagement and its systems always move together." : `${system?.name} moves together with its engagements and the other systems in them.` }}
        You can review the full list first.
      </p>
      <Select v-if="!props.to" v-model="target" :options="targets" label="Customer" placeholder="Choose a customer" />
      <template v-if="!system">
        <EngSystemPicker v-model="systemIds" :systems="systems" label="Systems" />
        <EngSystemPicker v-model="engagementIds" :systems="engagementChoices" label="Engagements" thing="engagement" />
      </template>
    </div>
    <div v-else class="flex flex-col gap-4">
      <p v-if="alsoSystems || alsoEngagements" class="text-sm text-ink-2">
        These are linked and move together:
        {{ [alsoSystems && `${plural(alsoSystems, "more system")}`, alsoEngagements && `${plural(alsoEngagements, "more engagement")}`].filter(Boolean).join(" and ") }} than you selected.
      </p>
      <div class="sk-scroll max-h-72 overflow-y-auto rounded-md border border-line">
        <ul class="divide-y divide-line">
          <li v-for="s in plan.systems" :key="s.id" class="flex items-baseline gap-3 px-3 py-2 text-sm">
            <Icon name="server" :size="14" class="shrink-0 self-center text-muted" />
            <span class="min-w-0 flex-1 text-ink [overflow-wrap:anywhere]">{{ s.name }}</span>
            <span class="font-mono text-xs text-muted">{{ s.key }}</span>
          </li>
          <li v-for="e in plan.engagements" :key="e.id" class="flex items-baseline gap-3 px-3 py-2 text-sm">
            <Icon name="layers" :size="14" class="shrink-0 self-center text-muted" />
            <span class="min-w-0 flex-1 text-ink [overflow-wrap:anywhere]">{{ e.title }}</span>
            <span class="font-mono text-xs text-muted">{{ e.code }}</span>
          </li>
        </ul>
      </div>
      <p v-if="plan.shutOut.length" class="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-ink" role="alert">
        <Icon name="user-x" :size="16" class="mt-0.5 shrink-0 text-danger" />
        <span><strong class="font-semibold">{{ plan.shutOut.join(", ") }}</strong> would lose access to what they work on. Remove them from it first, or give them access to {{ toName }}.</span>
      </p>
      <p v-else-if="to && delivered" class="flex items-start gap-2 rounded-md bg-sunken px-3 py-2.5 text-sm text-ink-2">
        <Icon name="eye" :size="16" class="mt-0.5 shrink-0 text-muted" />
        <span>Everybody at {{ toName }} will be able to see {{ delivered === 1 ? "the delivered report" : `the ${delivered} delivered reports` }} and the findings in {{ delivered === 1 ? "it" : "them" }}. Codes and history stay as they are.</span>
      </p>
    </div>
    <p v-if="error" class="mt-4 text-sm text-danger" role="alert">{{ error }}</p>
    <template #footer>
      <Button v-if="plan" variant="ghost" @click="(plan = null), (error = '')">Back</Button>
      <Button v-else variant="ghost" @click="open = false">Cancel</Button>
      <Button v-if="plan" variant="primary" :loading="busy" :disabled="!!plan.shutOut.length" @click="move">Move to {{ toName }}</Button>
      <Button v-else variant="primary" :loading="busy" :disabled="!chosen || !target" @click="look">Continue</Button>
    </template>
  </Dialog>
</template>
