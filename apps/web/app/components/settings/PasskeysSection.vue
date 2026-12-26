<script setup lang="ts">
import { browserSupportsWebAuthn } from "@simplewebauthn/browser";

interface Passkey {
  id: string;
  name: string;
  synced: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}
const props = defineProps<{ passkeys: Passkey[]; state: "on" | "off" | "not_set_up"; confirmsWithPassword: boolean; deviceName: string }>();
const emit = defineEmits<{ changed: [] }>();

const supported = ref(true);
onMounted(() => (supported.value = browserSupportsWebAuthn()));

const adding = ref(false);
const busy = ref(false);
const error = ref("");
const draft = reactive({ name: "", password: "" });
function startAdd() {
  Object.assign(draft, { name: props.deviceName, password: "" });
  error.value = "";
  adding.value = true;
}
async function add() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await addPasskey(draft);
    adding.value = false;
    toast.success("Passkey added", { description: "You can sign in with it next time." });
    emit("changed");
  } catch (e) {
    error.value = passkeyError(e);
  } finally {
    busy.value = false;
  }
}
// The password shouldn't linger once the dialog is gone.
watch(adding, (open) => !open && (draft.password = ""));

const renaming = ref<Passkey | null>(null);
const newName = ref("");
const renameOpen = computed({ get: () => !!renaming.value, set: (v) => !v && (renaming.value = null) });
function startRename(p: Passkey) {
  renaming.value = p;
  newName.value = p.name;
}
async function rename() {
  if (!newName.value.trim()) return;
  await api(`/api/account/passkeys/${renaming.value!.id}`, { method: "PATCH", body: { name: newName.value } });
  renaming.value = null;
  emit("changed");
}

const removing = ref<Passkey | null>(null);
const removeOpen = computed({ get: () => !!removing.value, set: (v) => !v && (removing.value = null) });
async function remove() {
  const { id } = removing.value!;
  removing.value = null;
  await api(`/api/account/passkeys/${id}`, { method: "DELETE" });
  toast.success("Passkey removed");
  emit("changed");
}
</script>

<template>
  <SettingsSection title="Passkeys" description="Sign in with your fingerprint, face, screen lock or a security key. A passkey can't be guessed, reused or phished.">
    <ul v-if="passkeys.length" class="divide-y divide-line rounded-sm border border-line">
      <li v-for="p in passkeys" :key="p.id" class="flex items-center gap-3 px-4 py-3">
        <Icon name="fingerprint" :size="16" class="shrink-0 text-muted" />
        <div class="min-w-0 flex-1">
          <p class="text-sm text-ink [overflow-wrap:anywhere]">
            {{ p.name }}
            <Badge v-if="p.synced" tone="muted" class="ml-1">Synced</Badge>
          </p>
          <p class="text-xs text-muted">Added {{ timeAgo(p.createdAt) }}, {{ p.lastUsedAt ? `last used ${timeAgo(p.lastUsedAt)}` : "not used yet" }}</p>
        </div>
        <Button size="xs" variant="ghost" :aria-label="`Rename ${p.name}`" @click="startRename(p)">Rename</Button>
        <Button size="xs" variant="ghost" :aria-label="`Remove ${p.name}`" @click="removing = p">Remove</Button>
      </li>
    </ul>
    <p v-if="state === 'off'" class="text-sm text-muted">An administrator turned passkeys off.{{ passkeys.length ? " Yours are kept, but can't sign you in." : "" }}</p>
    <p v-else-if="state === 'not_set_up'" class="text-sm text-muted">Passkeys aren't set up. An administrator must set NUXT_PUBLIC_ORIGIN to the app's public https address.</p>
    <p v-else-if="!supported" class="text-sm text-muted">This browser doesn't support passkeys.</p>
    <div v-else class="flex justify-end">
      <Button variant="secondary" icon="plus" @click="startAdd">Add a passkey</Button>
    </div>

    <Dialog v-model:open="adding" title="Add a passkey" size="sm">
      <form id="add-passkey" class="flex flex-col gap-4" @submit.prevent="add">
        <TextField v-if="confirmsWithPassword" v-model="draft.password" label="Current password" type="password" autocomplete="current-password" help="To confirm it's you." required autofocus />
        <p v-else class="text-sm text-ink-2">You must have signed in within the last 10 minutes. This confirms it's you.</p>
        <TextField v-model="draft.name" label="Name" help="So you recognise it later." />
        <ErrorText v-if="error">{{ error }}</ErrorText>
      </form>
      <template #footer>
        <Button variant="ghost" @click="adding = false">Cancel</Button>
        <Button type="submit" form="add-passkey" variant="primary" :loading="busy">Continue</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="renameOpen" title="Rename passkey" size="sm">
      <form id="rename-passkey" @submit.prevent="rename">
        <TextField v-model="newName" label="Name" autofocus required />
      </form>
      <template #footer>
        <Button variant="ghost" @click="renaming = null">Cancel</Button>
        <Button type="submit" form="rename-passkey" variant="primary" :disabled="!newName.trim()">Save</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="removeOpen" title="Remove passkey" size="sm">
      <p class="text-sm text-ink-2">Remove “{{ removing?.name }}”? It can no longer sign you in. Delete it from your device or password manager too, or the browser will keep offering it.</p>
      <template #footer>
        <Button variant="ghost" @click="removing = null">Cancel</Button>
        <Button variant="danger" @click="remove">Remove</Button>
      </template>
    </Dialog>
  </SettingsSection>
</template>
