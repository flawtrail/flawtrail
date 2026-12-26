<script lang="ts">
export interface GroupItem {
  id: string;
  name: string;
  description: string;
  customer: { id: string; name: string } | null;
  source: string;
  externalId: string;
  members: { id: string; name: string; title: string; active: boolean }[];
  systems: { id: string; name: string; role: string }[];
  fixes: number;
}
export interface GroupService {
  id: string;
  label: string;
  /** Turned on, and reading groups. */
  on: boolean;
  /** The groups it has mentioned so far. */
  seen: { id: string; name: string; people: number }[];
}
</script>

<script setup lang="ts">
import { Button, Dialog, Icon, Segmented, Select, Sheet, TextField, toast } from "@flawtrail/ui";
import type { FoundParty } from "~/utils/parties";

// One group: its name and who is in it. Either you add people, or a sign-in
// service says who they are, and then nobody changes that here.
const props = defineProps<{ /** null: a new one. */ group: GroupItem | null; services: GroupService[]; customers: { id: string; name: string }[] }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ changed: [] }>();

type Member = GroupItem["members"][number];
const form = reactive({ name: "", description: "", customer: OWN_CUSTOMER, source: "", externalId: "" });
const members = ref<Member[]>([]);
const saving = ref(false);
const deleting = ref(false);
const error = ref("");
watch(open, (o) => {
  if (!o) return;
  const g = props.group;
  Object.assign(form, { name: g?.name ?? "", description: g?.description ?? "", customer: g?.customer?.id ?? OWN_CUSTOMER, source: g?.source ?? "", externalId: g?.externalId ?? "" });
  members.value = [...(g?.members ?? [])];
  error.value = "";
});

const service = computed(() => props.services.find((s) => s.id === form.source));
/** Those to choose from. One that a group has already stays, also when it was turned off since. */
const offered = computed(() => props.services.filter((s) => s.on || s.id === props.group?.source));
const sources = computed(() => [{ label: "You", value: "", icon: "user-plus" }, ...offered.value.map((s) => ({ label: s.label, value: s.id, icon: "key-round" }))]);
const customerOptions = computed(() => [{ label: "Your own organisation", value: OWN_CUSTOMER }, ...props.customers.map((c) => ({ label: c.name, value: c.id, group: "Customers" }))]);
watch(() => form.customer, () => !props.group && (members.value = []));

const seen = computed(() => {
  const q = form.externalId.trim().toLowerCase();
  const all = service.value?.seen ?? [];
  if (all.some((g) => g.id.toLowerCase() === q)) return [];
  return all.filter((g) => !q || g.id.toLowerCase().includes(q) || g.name.toLowerCase().includes(q)).slice(0, 6);
});
const known = computed(() => service.value?.seen.find((g) => g.id.toLowerCase() === form.externalId.trim().toLowerCase()));
/** The list in the form is what it was: of a group that a service keeps. */
const same = computed(() => !!props.group && form.source === props.group.source && form.externalId.trim() === props.group.externalId);

const add = (p: FoundParty) => (members.value = [...members.value, { id: p.id, name: p.name, title: p.title ?? "", active: true }]);
const remove = (m: Member) => (members.value = members.value.filter((x) => x.id !== m.id));
const ids = (list: Member[]) => list.map((m) => m.id).sort().join();
const dirty = computed(() => {
  const g = props.group;
  return !g || form.name.trim() !== g.name || form.description.trim() !== g.description || !same.value || (!form.source && ids(members.value) !== ids(g.members));
});
const ready = computed(() => !!form.name.trim() && (!form.source || !!form.externalId.trim()));

async function save() {
  if (!ready.value || saving.value) return;
  saving.value = true;
  error.value = "";
  const g = props.group;
  const who = form.source ? { source: form.source, externalId: form.externalId.trim() } : { source: "", memberIds: members.value.map((m) => m.id) };
  const body = { name: form.name.trim(), description: form.description.trim(), ...(g && same.value && form.source ? {} : who) };
  try {
    if (g) await api(`/api/groups/${g.id}`, { method: "PATCH", body, quiet: true });
    else await api("/api/groups", { method: "POST", body: { ...body, customerId: customerId(form.customer) }, quiet: true });
    toast.success(g ? `Saved ${body.name}` : `Added ${body.name}`, g ? undefined : { description: "Add it to a system, or ask it to fix a finding." });
    open.value = false;
    emit("changed");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
async function destroy() {
  const g = props.group!;
  await api(`/api/groups/${g.id}`, { method: "DELETE" });
  toast.success(`Deleted ${g.name}`);
  deleting.value = false;
  open.value = false;
  emit("changed");
}
const loses = computed(() => {
  const g = props.group;
  return g ? [g.systems.length && plural(g.systems.length, "system"), g.fixes && plural(g.fixes, "open finding")].filter(Boolean).join(" and ") : "";
});
</script>

<template>
  <Sheet v-model:open="open" :title="group?.name ?? 'New group'" width-class="w-[min(94vw,480px)]">
    <div class="flex flex-col gap-6 px-5 py-5">
      <form class="flex flex-col gap-4" @submit.prevent="save">
        <TextField v-model="form.name" label="Name" placeholder="Portal developers" :autofocus="!group" required />
        <TextField v-model="form.description" label="Description" placeholder="What they do" />
        <Select v-if="customers.length && !group" v-model="form.customer" label="Belongs to" :options="customerOptions" help="A customer's group has its own people in it, and yours who work for it. This can't be changed later." />
        <p v-else-if="group?.customer" class="text-xs text-muted">Belongs to {{ group.customer.name }}.</p>

        <div class="flex flex-col gap-2">
          <span class="sk-label">Who says who is in it</span>
          <Segmented v-if="offered.length" v-model="form.source" full :options="sources" aria-label="Who says who is in it" />
          <p v-else class="text-xs text-muted">You do. It can also be Microsoft Entra ID or another sign-in service: turn on reading groups under <NuxtLink to="/settings/sign-in" class="font-medium text-accent hover:underline">Sign-in</NuxtLink>.</p>
        </div>

        <template v-if="service">
          <div class="flex flex-col gap-2">
            <TextField
              v-model="form.externalId"
              :label="form.source === 'microsoft' ? 'Object ID of the group' : 'What it is called there'"
              autocomplete="off"
              spellcheck="false"
              input-class="font-mono text-xs"
              :placeholder="form.source === 'microsoft' ? '00000000-0000-0000-0000-000000000000' : 'portal-developers'"
              :help="form.source === 'microsoft' ? 'In the Entra admin centre, under Groups. People in groups inside this one count too.' : 'The name, path or ID, exactly as the service sends it.'"
            />
            <div v-if="seen.length">
              <p class="mb-1 text-xs text-muted">Seen when people signed in</p>
              <ul class="flex flex-col">
                <li v-for="g in seen" :key="g.id">
                  <button type="button" class="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-hover" @click="form.externalId = g.id">
                    <span class="min-w-0 flex-1"><span v-if="g.name" class="block truncate text-sm text-ink-2">{{ g.name }}</span><span :class="['block truncate font-mono text-xs', g.name ? 'text-muted' : 'text-ink-2']">{{ g.id }}</span></span>
                    <span class="shrink-0 text-xs text-muted">{{ plural(g.people, "person", "people") }}</span>
                  </button>
                </li>
              </ul>
            </div>
            <p v-else-if="known && !same" class="text-xs text-muted">{{ known.name ? `${known.name}, with ` : "" }}{{ plural(known.people, "person", "people") }} so far.</p>
          </div>
          <p class="flex items-start gap-2 rounded-md bg-sunken px-3 py-2.5 text-xs text-ink-2">
            <Icon name="info" :size="14" class="mt-px shrink-0 text-muted" />
            <span>{{ service.on ? `People get in, or out, when they sign in with ${service.label}. Somebody who hasn't since you turned this on isn't in it yet.` : `Reading groups from ${service.label} is turned off, so who is in this one no longer changes.` }}</span>
          </p>
          <div v-if="same">
            <p class="sk-label mb-1.5">In it now</p>
            <ul v-if="members.length" class="divide-y divide-line rounded-md border border-line">
              <li v-for="m in members" :key="m.id" class="flex min-h-10 items-center gap-2.5 px-2.5 py-1.5 text-sm"><PersonCard :person="m" :size="22" /></li>
            </ul>
            <p v-else class="text-sm text-muted">Nobody yet.</p>
          </div>
        </template>

        <div v-else class="flex flex-col gap-2">
          <span class="sk-label">People</span>
          <ul v-if="members.length" class="divide-y divide-line rounded-md border border-line">
            <li v-for="m in members" :key="m.id" :class="['flex min-h-11 items-center gap-2.5 px-2.5 py-1.5', !m.active && 'opacity-55']">
              <PersonAvatar :person="m" :size="22" />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm text-ink">{{ m.name }}</span>
                <span v-if="m.title || !m.active" class="block truncate text-xs text-muted">{{ m.active ? m.title : "Deactivated" }}</span>
              </span>
              <Button size="xs" variant="ghost" square icon="x" :aria-label="`Remove ${m.name}`" @click="remove(m)" />
            </li>
          </ul>
          <PartySearch label="Add a person" placeholder="Add a person" people :customer="customerId(form.customer) ?? undefined" :except="members.map((m) => ({ kind: 'person' as const, id: m.id }))" @pick="add" />
        </div>

        <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
        <div class="flex justify-end gap-2">
          <Button variant="ghost" @click="open = false">Cancel</Button>
          <Button type="submit" variant="primary" :loading="saving" :disabled="!dirty || !ready">{{ group ? "Save" : "Add group" }}</Button>
        </div>
      </form>

      <template v-if="group">
        <section class="border-t border-line pt-5">
          <h3 class="mb-2 text-sm font-semibold text-ink">What it works on</h3>
          <ul v-if="group.systems.length" class="divide-y divide-line border-y border-line">
            <li v-for="s in group.systems" :key="s.id">
              <NuxtLink :to="`/systems/${s.id}`" class="flex items-center justify-between gap-3 py-2 text-sm hover:bg-hover"><span class="min-w-0 truncate text-ink">{{ s.name }}</span><span class="shrink-0 text-xs text-muted">{{ s.role === "owner" ? "Owner" : "Technical" }}</span></NuxtLink>
            </li>
          </ul>
          <p v-if="group.fixes" :class="['text-sm text-ink-2', group.systems.length && 'mt-2']">Asked to fix {{ plural(group.fixes, "open finding") }}.</p>
          <p v-if="!loses" class="text-sm text-muted">Nothing yet. Add it under Owners on a system, or as a fixer on a finding.</p>
        </section>
        <section class="border-t border-line pt-5">
          <Button variant="ghost" icon="trash-2" class="text-danger" @click="deleting = true">Delete group</Button>
        </section>
      </template>
    </div>
  </Sheet>

  <Dialog v-model:open="deleting" title="Delete group" size="sm">
    <p class="text-sm text-ink-2">Delete {{ group?.name }}? The people in it keep their accounts. <template v-if="loses">But whoever isn't on them otherwise no longer sees the {{ loses }} it works on.</template></p>
    <template #footer>
      <Button variant="ghost" @click="deleting = false">Cancel</Button>
      <Button variant="danger" @click="destroy">Delete</Button>
    </template>
  </Dialog>
</template>
