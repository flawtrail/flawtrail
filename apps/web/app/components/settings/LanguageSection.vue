<script setup lang="ts">
import { Button, Select } from "@flawtrail/ui";

// The language of Flawtrail for one person. A page is in one language as long as it is
// open, so choosing another loads it again.
const props = defineProps<{ /** What they chose; null: as the organisation. */ locale: string | null; organisation: string }>();

const AS_ORGANISATION = "organisation";
const { languages, options } = await useLanguages();
const choices = computed(() => [
  { value: AS_ORGANISATION, label: $t("account.language.asOrganisation", { language: languages.value?.languages.find((l) => l.code === props.organisation)?.name ?? props.organisation }) },
  ...options("app", props.locale),
]);
const chosen = ref(props.locale ?? AS_ORGANISATION);
const busy = ref(false);

async function save() {
  busy.value = true;
  try {
    await api("/api/account", { method: "PATCH", body: { locale: chosen.value === AS_ORGANISATION ? null : chosen.value } });
    location.reload();
  } catch {
    busy.value = false;
  }
}
</script>

<template>
  <form @submit.prevent="save">
    <SettingsSection :title="$t('account.language.title')" :description="$t('account.language.about')">
      <Select v-model="chosen" :options="choices" :aria-label="$t('account.language.title')" class="sm:w-2/3" />
      <p class="text-xs text-muted">
        <template v-if="languages?.pagesInEnglish">{{ $t("app.languages.partly") }}{{ " " }}</template>
        <TextParts text="account.language.help">
          <template #link="{ text }"><a href="https://flawtrail.com/docs/translating" target="_blank" rel="noopener" class="text-accent underline underline-offset-2">{{ text }}</a></template>
        </TextParts>
      </p>
      <div class="flex justify-end">
        <Button type="submit" variant="primary" :loading="busy" :disabled="chosen === (locale ?? AS_ORGANISATION)">{{ $t("account.language.save") }}</Button>
      </div>
    </SettingsSection>
  </form>
</template>
