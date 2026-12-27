<script setup lang="ts">
import { pdfPasswordProblem, PDF_PASSWORD_MAX } from "@flawtrail/core";
import { Button, Switch, TextField } from "@flawtrail/ui";

// Whether the PDFs of an engagement have a password, and changing it. What is chosen
// here is saved at once: a password that is only half turned on helps nobody.
const props = defineProps<{ engagement: EngagementDetail; canEdit: boolean }>();
const emit = defineEmits<{ changed: [] }>();
const { brand } = useBrand();

const always = computed(() => props.engagement.pdf.mode === "always");
const on = computed(() => props.engagement.pdf.protected);
const busy = ref(false);
/** Another one is another password to show. */
const made = ref(0);

async function save(body: { on?: boolean; password?: string | null }, said: string, description?: string) {
  busy.value = true;
  try {
    await api(`/api/engagements/${props.engagement.id}/pdf-password`, { method: "PUT", body });
    made.value++;
    writing.value = false;
    toast.success(said, { description });
    emit("changed");
  } catch {
    // api() said why.
  } finally {
    busy.value = false;
  }
}
const FROM_NOW = "It is on every PDF that is downloaded from now on. Files that somebody has already keep the old one.";

const writing = ref(false);
const own = ref("");
const problem = computed(() => pdfPasswordProblem(own.value, [props.engagement.code, props.engagement.title, brand.value.name, props.engagement.customer?.name ?? ""]));
function write() {
  own.value = "";
  writing.value = true;
}
</script>

<template>
  <SettingsSection id="pdf-password" title="PDF password" description="Whoever opens a PDF of this report has to type it: the report as it stands, each delivered version and the customer letter.">
    <p v-if="always" class="text-sm text-ink-2">Your organisation puts a password on every PDF.</p>
    <Switch v-else :model-value="on" label="The PDFs have a password" :disabled="!canEdit || busy" @update:model-value="(v: boolean) => save({ on: v }, v ? 'PDFs have a password now' : 'PDFs have no password now', v ? 'Versions delivered before get it too.' : undefined)" />
    <template v-if="on">
      <PdfPassword :key="made" :engagement-id="engagement.id" />
      <p class="text-xs text-muted">Send it another way than the file. A Word file has no password, and neither has what somebody prints from the print view.</p>
      <template v-if="canEdit">
        <form v-if="writing" class="flex flex-col gap-3" @submit.prevent="!problem && save({ password: own }, 'Password changed', FROM_NOW)">
          <TextField v-model="own" label="Your own password" autofocus autocomplete="off" :maxlength="PDF_PASSWORD_MAX" input-class="font-mono" :error="own ? problem : null" help="At least 14 characters. Whoever has the file can guess as often as they like." />
          <div class="flex justify-end gap-2">
            <Button variant="ghost" size="sm" @click="writing = false">Cancel</Button>
            <Button type="submit" variant="primary" size="sm" :loading="busy" :disabled="!!problem">Use this password</Button>
          </div>
        </form>
        <div v-else class="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon="refresh-cw" :disabled="busy" @click="save({ password: null }, 'New password made', FROM_NOW)">Make a new one</Button>
          <Button variant="secondary" size="sm" icon="pencil-line" :disabled="busy" @click="write">Write your own</Button>
        </div>
      </template>
    </template>
  </SettingsSection>
</template>
