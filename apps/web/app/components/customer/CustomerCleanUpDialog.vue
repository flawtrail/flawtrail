<script setup lang="ts">
import { CLEAN_UP_MONTHS_MAX, type CleanUp } from "@flawtrail/core";
import { Button, Dialog, ErrorText, Segmented, toast } from "@flawtrail/ui";

// A time of its own after which parts of this customer's engagements are deleted: a
// contract often says how long you may keep what you found.
const props = defineProps<{ customer: { id: string; name: string; cleanUpMonths: number | null; cleanUpWhat: string[] } }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [] }>();

const mode = ref<"usual" | "never" | "own">("usual");
const months = ref(24);
const what = ref<CleanUp[]>([]);
const busy = ref(false);
const error = ref("");
watch(open, (o) => {
  if (!o) return;
  const c = props.customer;
  mode.value = c.cleanUpMonths === null ? "usual" : c.cleanUpMonths ? "own" : "never";
  months.value = c.cleanUpMonths || 24;
  what.value = c.cleanUpWhat.length ? (c.cleanUpWhat as CleanUp[]) : ["evidence"];
  error.value = "";
});
const valid = computed(() => mode.value !== "own" || (!!what.value.length && months.value >= 1 && months.value <= CLEAN_UP_MONTHS_MAX));
async function save() {
  if (!valid.value || busy.value) return;
  busy.value = true;
  error.value = "";
  const own = mode.value === "own";
  try {
    await api(`/api/customers/${props.customer.id}`, { method: "PATCH", body: { cleanUpMonths: own ? Math.round(months.value) : mode.value === "never" ? 0 : null, ...(own && { cleanUpWhat: what.value }) }, quiet: true });
    open.value = false;
    toast.success("Saved", own ? { description: "Nothing is deleted before it has been announced for 30 days." } : undefined);
    emit("saved");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" title="Old engagements" :description="`What is deleted of ${customer.name}'s engagements after a time.`" size="md">
    <form id="customer-clean-up" class="flex flex-col gap-5" @submit.prevent="save">
      <Segmented
        v-model="mode"
        aria-label="Which time counts"
        :options="[
          { label: 'As for everybody', value: 'usual' },
          { label: 'Its own', value: 'own' },
          { label: 'Never', value: 'never' },
        ]"
      />
      <CleanUpFields v-if="mode === 'own'" v-model:months="months" v-model:what="what" />
      <p v-else class="text-sm text-ink-2">{{ mode === "never" ? "Nothing of this customer's engagements is deleted because of its age, whatever counts for the others." : "What your organisation has chosen under Settings, Old engagements." }}</p>
      <ErrorText v-if="error">{{ error }}</ErrorText>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" type="submit" form="customer-clean-up" :loading="busy" :disabled="!valid">Save</Button>
    </template>
  </Dialog>
</template>
