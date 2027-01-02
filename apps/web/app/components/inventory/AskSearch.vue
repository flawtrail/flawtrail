<script setup lang="ts">
import type { InventorySearch } from "@flawtrail/core";
import { Button, ErrorText, Popover, TextField } from "@flawtrail/ui";

// A question in plain words: "web servers in France without an owner". The assistant writes it as a search in our own words,
// and the page puts that in its filters, where one sees what is searched for and can change it.
const emit = defineEmits<{ found: [s: InventorySearch] }>();
const { me } = useMe();
const open = ref(false);
const question = ref("");
const asking = ref(false);
const failed = ref("");
/** What the search doesn't say. With something here it stays open, so that nobody takes the list for the whole answer. */
const missing = ref<string[]>([]);
let abort: AbortController | null = null;
async function ask() {
  if (!question.value.trim() || asking.value) return;
  const run = (abort = new AbortController());
  [asking.value, failed.value, missing.value] = [true, "", []];
  try {
    let said: InventorySearch | null = null;
    for await (const e of postEvents("/api/ai/inventory-search", { question: question.value }, run.signal)) if (e.type === "done") said = e.data as unknown as InventorySearch;
    if (!said) return void (failed.value = $t("inventory.ask.lost"));
    missing.value = said.missing;
    if (said.search) emit("found", said);
    if (!said.missing.length) open.value = false;
  } catch (e) {
    if (!run.signal.aborted) failed.value = errorMessage(e);
  } finally {
    asking.value = false;
  }
}
watch(open, (on) => {
  if (on) [failed.value, missing.value] = ["", []];
  else abort?.abort();
});
onBeforeUnmount(() => abort?.abort());
</script>

<template>
  <Popover v-model:open="open" content-class="w-96 p-4">
    <Button size="sm" variant="ghost" square icon="sparkles" class="max-sm:size-9" :aria-label="$t('inventory.ask.plain')" :title="$t('inventory.ask.plain')" />
    <template #content>
      <form class="flex flex-col gap-3" @submit.prevent="ask">
        <TextField v-model="question" :label="$t('inventory.ask.plain')" :placeholder="$t('inventory.ask.plainPlaceholder')" :help="$t('inventory.ask.plainHelp')" :maxlength="500" />
        <ErrorText v-if="failed">{{ failed }}</ErrorText>
        <div v-if="missing.length" class="text-sm text-ink-2" role="status">
          <p class="font-medium text-ink">{{ $t("inventory.ask.missing") }}</p>
          <ul class="mt-0.5 list-disc pl-5 [overflow-wrap:anywhere]"><li v-for="m in missing" :key="m">{{ m }}</li></ul>
        </div>
        <p class="text-xs text-muted">{{ $t("inventory.ask.plainSent") }}<template v-if="me?.ai?.notice">{{ ` ${me.ai.notice}` }}</template></p>
        <Button type="submit" size="sm" variant="primary" class="self-end" :loading="asking" :disabled="!question.trim()">{{ $t("inventory.ask.write") }}</Button>
      </form>
    </template>
  </Popover>
</template>
