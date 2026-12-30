<script setup lang="ts">
import { Checkbox, TextArea } from "@flawtrail/ui";

const tags = usePolicyPart("tags");
const exposure = usePolicyPart("exposure");
/** One on each line, as they are written. They become a list when somebody is done with the line. */
const written = ref("");
const listed = (s: string) => [...new Map(s.split("\n").map((t) => t.trim().slice(0, 60)).filter(Boolean).map((t) => [t.toLowerCase(), t])).values()].slice(0, 100);
watch(() => tags.value.suggested, (now) => sameSetting(listed(written.value), now) || (written.value = now.join("\n")), { immediate: true });
watch(written, (v) => sameSetting(listed(v), tags.value.suggested) || (tags.value.suggested = listed(v)));
</script>

<template>
  <PolicySection part="tags" :title="$t('inventory.settings.tags.title')" :description="$t('inventory.settings.tags.help')">
    <Checkbox v-model="tags.inherit" :label="$t('inventory.settings.tags.inherit')" :help="$t('inventory.settings.tags.inheritHelp')" />
    <TextArea v-model="written" :rows="5" autosize :label="$t('inventory.settings.tags.suggested')" :help="$t('inventory.settings.tags.suggestedHelp')" />
  </PolicySection>
  <PolicySection part="exposure" :title="$t('inventory.settings.exposure.title')" :description="$t('inventory.settings.exposure.help')">
    <Checkbox v-model="exposure.publicIsExposed" :label="$t('inventory.settings.exposure.public')" :help="$t('inventory.settings.exposure.publicHelp')" />
    <AfterField v-model="exposure.staleDays" :label="$t('inventory.settings.exposure.stale')" :help="$t('inventory.settings.exposure.staleHelp')" :never="$t('inventory.settings.never')" :after="$t('inventory.settings.after')" span="days" :usual="90" :max="3650" />
  </PolicySection>
</template>
