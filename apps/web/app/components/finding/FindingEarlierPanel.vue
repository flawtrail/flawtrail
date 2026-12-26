<script setup lang="ts">
import { writtenParts } from "@flawtrail/core";
import { Button } from "@flawtrail/ui";
import { watchDebounced } from "@vueuse/core";
import type { FindingDetail, SimilarFinding } from "~/utils/finding-types";

// Beside a finding: the same problem in earlier engagements. While parts of this
// one are empty, they can be filled with what was written then.
const props = defineProps<{ finding: FindingDetail }>();
const emit = defineEmits<{ changed: [] }>();

// It comes with the page. Fetched afterwards, it pushed what is below it down just
// as somebody pressed a button there.
const { data, refresh } = useLazyFetch<{ items: SimilarFinding[] }>(() => `/api/findings/${props.finding.id}/similar`, { key: `finding-similar-${props.finding.id}` });
const items = computed(() => data.value?.items ?? []);
watchDebounced(() => [props.finding.title, props.finding.cwe, props.finding.system?.id].join("\n"), () => refresh(), { debounce: 600 });

const written = computed(() => writtenParts(props.finding));
const fits = (f: SimilarFinding) => props.finding.access.canEdit && f.parts.some((k) => !written.value.includes(k));
const busy = ref<string | null>(null);
async function use(f: SimilarFinding) {
  if (busy.value) return;
  busy.value = f.id;
  try {
    const { parts } = await api<{ parts: string[] }>(`/api/findings/${props.finding.id}/reuse`, { method: "POST", body: { from: f.id } });
    toast.success(`Filled in the ${new Intl.ListFormat("en-GB").format(parts)}`, {
      description: f.customer ? "It is from another customer: read it for names. The version history has what was here before." : "Go through it and make it fit. The version history has what was here before.",
      duration: 9000,
    });
    emit("changed");
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <section v-if="items.length" aria-label="Found before" class="border-t border-line py-4">
    <h2 class="mb-2.5 text-[0.8125rem] font-semibold text-ink">Found before</h2>
    <FindingEarlier :items="items">
      <template #default="{ item }">
        <Button v-if="fits(item)" size="xs" variant="secondary" :loading="busy === item.id" :disabled="!!busy" @click="use(item)">Use its text</Button>
      </template>
    </FindingEarlier>
  </section>
</template>
