<script setup lang="ts">
import type { InternalApi } from "nitropack/types";

// Makes an API key of one's own, for a script or a tool: what it can do, where
// it works and for how long. It never does more than the person themselves.

type Options = InternalApi["/api/account/keys/options"]["get"];
type Key = InternalApi["/api/account/keys"]["post"];

const props = defineProps<{
  /** The address it is used at. */
  origin: string;
}>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ made: [] }>();

const form = reactive({ name: "", expires: "90", password: "" });
const choice = ref(noChoice());
const options = ref<Options | null>(null);
/** How they show that it's them. They may have signed in a while ago. */
const needs = ref<Options["needs"]>("");
const busy = ref(false);
const made = ref<Key | null>(null);

watch(open, async (now) => {
  // The secret is dropped from memory as soon as the dialog closes, and the password too.
  made.value = null;
  form.password = "";
  if (!now) return;
  Object.assign(form, { name: "", expires: "90" });
  choice.value = noChoice();
  // Asked again each time: what they can choose may have changed, and so may how long ago they signed in.
  options.value = null;
  try {
    options.value = await api<Options>("/api/account/keys/options");
  } catch {
    open.value = false;
    return;
  }
  needs.value = options.value.needs;
  choice.value = { ...choice.value, rights: usualRights(options.value.rights) };
});

const picked = computed(() => (options.value?.engagements ?? []).filter((e) => choice.value.picked.includes(e.id)));
const inventories = computed(() => pickedInventories(choice.value, options.value?.inventories ?? null));
/** Why it can't be made yet. */
const missing = computed(() => {
  if (!form.name.trim()) return $t("settings.keys.needsName");
  if (usesInventory(choice.value.rights) && !inventories.value.length) return $t("settings.keys.needsInventory");
  if (!choice.value.all && !picked.value.length && !worksWithout(choice.value.rights)) return $t("settings.keys.needsEngagement");
  return needs.value === "password" && !form.password ? $t("settings.keys.needsPassword") : "";
});
const ready = computed(() => !!options.value && !missing.value && needs.value !== "sign-in");
async function make() {
  if (!ready.value || busy.value) return;
  busy.value = true;
  try {
    made.value = await api<Key>("/api/account/keys", { method: "POST", body: { ...newKeyBody(form.name, { ...choice.value, picked: picked.value.map((e) => e.id), inventories: inventories.value }, form.expires), password: form.password } });
    form.password = "";
    emit("made");
  } catch (e) {
    // The dialog may have been open since before the ten minutes were over.
    const now = (e as { data?: { data?: { needs?: Options["needs"] } } }).data?.data?.needs;
    if (now) needs.value = now;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="made ? $t('settings.keys.copyNow') : $t('settings.keys.newKey')" :description="made ? undefined : $t('settings.keys.about')" size="lg" :stay="!!made">
    <form v-if="!made" class="flex flex-col gap-5" @submit.prevent="make">
      <div class="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        <TextField v-model="form.name" :label="$t('app.common.name')" :placeholder="$t('settings.keys.ownExample')" :help="$t('settings.keys.nameHelp')" autofocus required :maxlength="80" />
        <Select v-model="form.expires" :label="$t('settings.keys.expires')" :options="keyExpiry()" :help="$t('settings.keys.expiresHelp')" />
      </div>
      <KeyChoices v-model="choice" own :offered="options?.rights ?? []" :engagements="options?.engagements ?? null" :inventories="options?.inventories ?? null" />
      <Notice v-if="needs === 'sign-in'">{{ $t("settings.keys.signInAgain") }}</Notice>
      <div v-if="needs === 'password'" class="grid gap-x-5 sm:grid-cols-2">
        <TextField v-model="form.password" type="password" autocomplete="current-password" :label="$t('settings.keys.password')" :help="$t('settings.keys.passwordHelp')" />
      </div>
      <!-- Enter in a field makes it too. -->
      <button type="submit" class="hidden" tabindex="-1" aria-hidden="true" />
    </form>
    <KeyMade v-else :secret="made.secret" :rights="made.rights" :expires-at="made.expiresAt" :agent="null" :all="made.reach === 'owner'" :codes="picked.map((e) => e.code)" :inventories="inventoriesFrom(made.inventoryOf, options?.inventories ?? null)" :origin="props.origin" />

    <template #footer>
      <template v-if="!made">
        <p v-if="missing" class="mr-auto text-xs text-muted">{{ missing }}</p>
        <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
        <Button variant="primary" :loading="busy" :disabled="!ready" @click="make">{{ $t("settings.keys.create") }}</Button>
      </template>
      <Button v-else variant="primary" @click="open = false">{{ $t("app.common.done") }}</Button>
    </template>
  </Dialog>
</template>
