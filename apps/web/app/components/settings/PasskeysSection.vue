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
    toast.success($t("account.passkeys.added"), { description: $t("account.passkeys.addedAbout") });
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
  toast.success($t("account.passkeys.removed"));
  emit("changed");
}
</script>

<template>
  <SettingsSection :title="$t('account.passkeys.title')" :description="$t('account.passkeys.about')">
    <ul v-if="passkeys.length" class="divide-y divide-line rounded-sm border border-line">
      <li v-for="p in passkeys" :key="p.id" class="flex items-center gap-3 px-4 py-3">
        <Icon name="fingerprint" :size="16" class="shrink-0 text-muted" />
        <div class="min-w-0 flex-1">
          <p class="text-sm text-ink [overflow-wrap:anywhere]">
            {{ p.name }}
            <Badge v-if="p.synced" tone="muted" class="ml-1">{{ $t("account.passkeys.synced") }}</Badge>
          </p>
          <p class="text-xs text-muted">{{ p.lastUsedAt ? $t("account.passkeys.addedUsed", { added: timeAgo(p.createdAt), used: timeAgo(p.lastUsedAt) }) : $t("account.passkeys.addedUnused", { added: timeAgo(p.createdAt) }) }}</p>
        </div>
        <Button size="xs" variant="ghost" :aria-label="$t('app.common.renameThis', { name: p.name })" @click="startRename(p)">{{ $t("app.common.rename") }}</Button>
        <Button size="xs" variant="ghost" :aria-label="$t('app.common.removeThis', { name: p.name })" @click="removing = p">{{ $t("app.common.remove") }}</Button>
      </li>
    </ul>
    <p v-if="state === 'off'" class="text-sm text-muted">{{ $t(passkeys.length ? "account.passkeys.offKept" : "account.passkeys.off") }}</p>
    <p v-else-if="state === 'not_set_up'" class="text-sm text-muted">{{ $t("account.passkeys.notSetUp") }}</p>
    <p v-else-if="!supported" class="text-sm text-muted">{{ $t("account.passkeys.notSupported") }}</p>
    <div v-else class="flex justify-end">
      <Button variant="secondary" icon="plus" @click="startAdd">{{ $t("account.passkeys.add") }}</Button>
    </div>

    <Dialog v-model:open="adding" :title="$t('account.passkeys.add')" size="sm">
      <form id="add-passkey" class="flex flex-col gap-4" @submit.prevent="add">
        <TextField v-if="confirmsWithPassword" v-model="draft.password" :label="$t('account.password.current')" type="password" autocomplete="current-password" :help="$t('account.password.confirm')" required autofocus />
        <p v-else class="text-sm text-ink-2">{{ $t("account.password.recent") }}</p>
        <TextField v-model="draft.name" :label="$t('app.common.name')" :help="$t('account.passkeys.nameHelp')" />
        <ErrorText v-if="error">{{ error }}</ErrorText>
      </form>
      <template #footer>
        <Button variant="ghost" @click="adding = false">{{ $t("app.common.cancel") }}</Button>
        <Button type="submit" form="add-passkey" variant="primary" :loading="busy">{{ $t("app.common.continue") }}</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="renameOpen" :title="$t('account.passkeys.renameTitle')" size="sm">
      <form id="rename-passkey" @submit.prevent="rename">
        <TextField v-model="newName" :label="$t('app.common.name')" autofocus required />
      </form>
      <template #footer>
        <Button variant="ghost" @click="renaming = null">{{ $t("app.common.cancel") }}</Button>
        <Button type="submit" form="rename-passkey" variant="primary" :disabled="!newName.trim()">{{ $t("app.common.save") }}</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="removeOpen" :title="$t('account.passkeys.removeTitle')" size="sm">
      <p class="text-sm text-ink-2">{{ $t("account.passkeys.removeAbout", { name: removing?.name }) }}</p>
      <template #footer>
        <Button variant="ghost" @click="removing = null">{{ $t("app.common.cancel") }}</Button>
        <Button variant="danger" @click="remove">{{ $t("app.common.remove") }}</Button>
      </template>
    </Dialog>
  </SettingsSection>
</template>
