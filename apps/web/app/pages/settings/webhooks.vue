<script setup lang="ts">
import type { ActivityAction } from "@flawtrail/core";
import { Badge, Button, Dialog, EmptyState, Field, Icon, Segmented, Sheet, StatusMark, Switch, TextField, toast } from "@flawtrail/ui";

// Webhooks: Flawtrail tells other systems (chat, SIEM, ticketing) when something
// happens. The worker sends; docs/WEBHOOKS.md is for whoever builds a receiver.

useHead({ title: "Webhooks" });

const { data: webhooks, refresh } = await useFetch<WebhookItem[]>("/api/webhooks", { default: () => [] });

const sends = (w: WebhookItem) => (w.events === "all" ? "Every event" : w.events.length === 1 ? eventName(w.events[0]!) : plural(w.events.length, "event"));

async function setEnabled(w: WebhookItem, enabled: boolean) {
  await api(`/api/webhooks/${w.id}`, { method: "PATCH", body: { enabled } }).catch(() => undefined);
  await refresh();
  if (webhooks.value.find((x) => x.id === w.id)?.enabled === enabled) toast.success(enabled ? `${w.name} is on` : `${w.name} is off`, enabled ? undefined : { description: "What was waiting to go out isn't sent." });
}

// ── Create and edit ──
const editing = ref<WebhookItem | "new" | null>(null);
const editOpen = computed({ get: () => !!editing.value, set: (v) => !v && (editing.value = null) });
const form = reactive({ name: "", url: "", every: "all" as "all" | "some", events: [] as ActivityAction[], enabled: true });
const urlError = ref<string | null>(null);
function startEdit(w: WebhookItem | "new") {
  Object.assign(form, w === "new" ? { name: "", url: "", every: "all", events: [], enabled: true } : { name: w.name, url: w.url, every: w.events === "all" ? "all" : "some", events: w.events === "all" ? [] : [...w.events], enabled: w.enabled });
  urlError.value = null;
  editing.value = w;
}
watch(() => form.url, () => (urlError.value = null));
const canSave = computed(() => !!form.name.trim() && !!form.url.trim() && (form.every === "all" || !!form.events.length));
const busy = ref(false);
async function save() {
  if (!canSave.value || busy.value) return;
  busy.value = true;
  const body = { name: form.name.trim(), url: form.url.trim(), events: form.every === "all" ? "all" : form.events, enabled: form.enabled };
  try {
    if (editing.value === "new") {
      const w = await api<{ id: string; name: string; secret: string }>("/api/webhooks", { method: "POST", body, quiet: true });
      secret.value = { value: w.secret, name: w.name, renewed: false };
    } else {
      await api(`/api/webhooks/${(editing.value as WebhookItem).id}`, { method: "PATCH", body, quiet: true });
      toast.success(`Saved ${body.name}`);
    }
    editing.value = null;
    await refresh();
  } catch (e) {
    urlError.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

// ── The secret, shown once ──
const secret = ref<{ value: string; name: string; renewed: boolean } | null>(null);
// Dropped from memory as soon as the dialog closes.
const secretOpen = computed({ get: () => !!secret.value, set: (v) => !v && (secret.value = null) });
async function copySecret() {
  try {
    await navigator.clipboard.writeText(secret.value!.value);
    toast.success("Secret copied");
  } catch {
    toast.error("Couldn't copy", { description: "Select the text and copy it by hand." });
  }
}

// ── Detail ──
const selectedId = ref<string | null>(null);
const selected = computed(() => webhooks.value.find((w) => w.id === selectedId.value) ?? null);
const sheetOpen = computed({ get: () => !!selected.value, set: (v) => !v && (selectedId.value = null) });
const deliveries = useTemplateRef<{ refresh: () => Promise<void> }>("deliveries");
const testing = ref(false);
async function test(w: WebhookItem) {
  testing.value = true;
  try {
    await api(`/api/webhooks/${w.id}/ping`, { method: "POST" });
    await deliveries.value?.refresh();
  } finally {
    testing.value = false;
  }
}

const confirming = ref<{ what: "secret" | "delete"; webhook: WebhookItem } | null>(null);
const confirmOpen = computed({ get: () => !!confirming.value, set: (v) => !v && (confirming.value = null) });
async function confirmed() {
  const { what, webhook: w } = confirming.value!;
  if (what === "secret") {
    const r = await api<{ secret: string }>(`/api/webhooks/${w.id}/secret`, { method: "POST" });
    secret.value = { value: r.secret, name: w.name, renewed: true };
  } else {
    await api(`/api/webhooks/${w.id}`, { method: "DELETE" });
    selectedId.value = null;
    toast.success(`Deleted ${w.name}`);
    await refresh();
  }
  confirming.value = null;
}
</script>

<template>
  <PageBody width="lg">
    <PageHeader title="Webhooks" description="Tell another system when something happens here: a chat channel when a report is delivered, a ticket when a finding is released, a SIEM about every change.">
      <Button variant="primary" icon="plus" @click="startEdit('new')">New webhook</Button>
    </PageHeader>

    <template v-if="webhooks.length">
      <table class="sk-table sk-directory table-fixed">
        <thead>
          <tr>
            <th>Webhook</th>
            <th class="hidden w-40 @[44rem]/page:table-cell">Sends</th>
            <th class="hidden w-52 @[31rem]/page:table-cell">Last result</th>
            <th class="w-16 text-right">On</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="w in webhooks" :key="w.id" data-href tabindex="0" class="focus-visible:bg-hover focus-visible:outline-none" @click="selectedId = w.id" @keydown.enter.self="selectedId = w.id">
            <td class="py-2">
              <p class="truncate font-medium text-ink" :title="w.name">{{ w.name }}</p>
              <p class="truncate font-mono text-xs text-muted" :title="w.host">{{ w.host }}</p>
              <StatusMark v-if="w.last" :tone="deliveryState(w.last).tone" :label="deliveryState(w.last).label" class="mt-1 @[31rem]/page:hidden" />
            </td>
            <td class="hidden text-ink-2 @[44rem]/page:table-cell">{{ sends(w) }}</td>
            <td class="hidden @[31rem]/page:table-cell">
              <template v-if="w.last">
                <StatusMark :tone="deliveryState(w.last).tone" :label="deliveryState(w.last).label" />
                <p class="truncate text-xs text-muted" :title="w.last.error ?? undefined">{{ w.last.responseStatus ? `${w.last.responseStatus}, ` : "" }}{{ timeAgo(w.last.createdAt) }}</p>
              </template>
              <span v-else class="text-xs text-muted">Nothing sent yet</span>
            </td>
            <td class="text-right" @click.stop>
              <Switch :model-value="w.enabled" :aria-label="`${w.name} on`" class="justify-end" @update:model-value="(v: boolean) => setEnabled(w, v)" />
            </td>
          </tr>
        </tbody>
      </table>
      <p class="mt-4 flex items-start gap-2 text-sm text-muted"><Icon name="shield-check" :size="15" class="mt-0.5 shrink-0" />Requests say what happened, who did it and where, with a link. They never carry a finding's title or text, comments, evidence or IP addresses.</p>
    </template>
    <EmptyState v-else icon="webhook" title="No webhooks yet" description="A webhook sends a short signed message to an address you choose whenever something happens, such as a finding being released or a risk accepted. It carries references and links, never a finding's title or text." compact>
      <Button variant="primary" icon="plus" @click="startEdit('new')">New webhook</Button>
    </EmptyState>

    <!-- Detail -->
    <Sheet v-model:open="sheetOpen" :title="selected?.name" width-class="w-[min(94vw,600px)]">
      <div v-if="selected" class="flex flex-col gap-6 px-5 py-5">
        <section class="flex flex-col gap-3">
          <dl class="grid grid-cols-[5rem_minmax(0,1fr)] gap-y-1.5 text-sm">
            <dt class="text-muted">Host</dt>
            <dd class="font-mono text-xs leading-5 text-ink [overflow-wrap:anywhere]">{{ selected.host }}</dd>
            <dt class="text-muted">Sends</dt>
            <dd class="text-ink">
              <template v-if="selected.events === 'all'">Every event, except sign-ins and administration</template>
              <span v-else class="flex flex-wrap gap-1"><Badge v-for="e in selected.events" :key="e">{{ eventName(e) }}</Badge></span>
            </dd>
          </dl>
          <div class="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" icon="send" :disabled="!selected.enabled" :loading="testing" @click="test(selected)">Send test event</Button>
            <Button size="sm" variant="secondary" icon="pencil-line" @click="startEdit(selected)">Edit</Button>
            <Button size="sm" variant="ghost" icon="key-round" @click="confirming = { what: 'secret', webhook: selected }">New secret</Button>
            <Button size="sm" variant="ghost" icon="trash-2" class="text-danger" @click="confirming = { what: 'delete', webhook: selected }">Delete</Button>
          </div>
          <p v-if="!selected.enabled" class="text-xs text-muted">This webhook is off. Nothing is sent until you turn it on.</p>
        </section>

        <section>
          <h3 class="text-sm font-semibold text-ink">Deliveries</h3>
          <p class="mt-0.5 mb-2 text-xs text-muted">Kept for 30 days. A delivery that fails is tried eight times over about 21 hours; a test only once.</p>
          <WebhookDeliveries ref="deliveries" :key="selected.id" :webhook-id="selected.id" :enabled="selected.enabled" @settled="refresh" />
        </section>

        <section>
          <h3 class="mb-2 text-sm font-semibold text-ink">Checking that a request is genuine</h3>
          <WebhookVerify />
        </section>
      </div>
    </Sheet>

    <!-- Create and edit -->
    <Dialog v-model:open="editOpen" :title="editing === 'new' ? 'New webhook' : 'Edit webhook'" size="md">
      <form class="flex flex-col gap-4" @submit.prevent="save">
        <TextField v-model="form.name" label="Name" placeholder="e.g. Security channel" autofocus required />
        <TextField v-model="form.url" label="Address" placeholder="https://" autocomplete="off" inputmode="url" required :error="urlError" help="Where to send. The audit log records only the host, because the rest can hold a secret." />
        <Field label="Events">
          <Segmented
            v-model="form.every"
            :options="[
              { label: 'Every event', value: 'all' },
              { label: 'Only some', value: 'some' },
            ]"
          />
        </Field>
        <p v-if="form.every === 'all'" class="-mt-2 text-xs text-muted">Everything that happens to engagements, findings, reports, systems and the library. Sign-ins and administration are sent only when you choose them under “Only some”.</p>
        <WebhookEvents v-else v-model="form.events" />
        <Switch v-model="form.enabled" label="On" help="Send events from now on." />
        <button type="submit" class="hidden" tabindex="-1" aria-hidden="true" />
      </form>
      <template #footer>
        <Button variant="ghost" @click="editing = null">Cancel</Button>
        <Button variant="primary" :loading="busy" :disabled="!canSave" @click="save">{{ editing === "new" ? "Create webhook" : "Save changes" }}</Button>
      </template>
    </Dialog>

    <!-- The secret -->
    <Dialog v-model:open="secretOpen" title="Copy the signing secret now" size="lg">
      <div v-if="secret" class="flex flex-col gap-4">
        <p class="flex items-start gap-2 rounded-sm bg-warning-soft px-3 py-2 text-sm text-ink-2">
          <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0 text-warning" />
          <span>This is the only time the secret for {{ secret.name }} is shown. {{ secret.renewed ? "Requests are signed with it from now on: give it to the receiver." : "Give it to the receiver, which uses it to check that requests come from here." }}</span>
        </p>
        <Field label="Signing secret">
          <div class="flex items-center gap-1">
            <code class="sk-input flex min-w-0 flex-1 items-center truncate font-mono text-xs select-all" data-secret>{{ secret.value }}</code>
            <Button variant="secondary" size="sm" icon="copy" @click="copySecret">Copy</Button>
          </div>
        </Field>
        <WebhookVerify />
      </div>
      <template #footer>
        <Button variant="primary" @click="secret = null">Done</Button>
      </template>
    </Dialog>

    <!-- Confirm -->
    <Dialog v-model:open="confirmOpen" :title="confirming?.what === 'secret' ? 'Make a new secret' : 'Delete webhook'" size="sm">
      <p v-if="confirming?.what === 'secret'" class="text-sm text-ink-2">The current secret stops signing at once, so the receiver refuses requests until it has the new one. What it refuses is tried again later.</p>
      <p v-else class="text-sm text-ink-2">Delete “{{ confirming?.webhook.name }}” and its delivery history? What is waiting to go out isn't sent. This can't be undone.</p>
      <template #footer>
        <Button variant="ghost" @click="confirming = null">Cancel</Button>
        <Button :variant="confirming?.what === 'secret' ? 'primary' : 'danger'" @click="confirmed">{{ confirming?.what === "secret" ? "Make a new secret" : "Delete" }}</Button>
      </template>
    </Dialog>
  </PageBody>
</template>
