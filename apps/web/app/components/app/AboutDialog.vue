<script setup lang="ts">
import { Button, Dialog, ProductMark } from "@flawtrail/ui";

// Which version runs here, and where its source is. The licence (AGPL-3.0,
// section 13) asks for that offer to everyone who uses Flawtrail over a network,
// so whoever changes it sets NUXT_PUBLIC_SOURCE_URL to their own copy.
const open = useState("about-open", () => false);
const { public: config } = useRuntimeConfig();
const name = config.appName;
</script>

<template>
  <Dialog v-model:open="open" :title="$t('app.about.title', { name })" size="sm">
    <div class="flex flex-col gap-3 text-sm text-ink-2">
      <p class="flex items-center gap-3">
        <ProductMark :size="44" />
        <span>
          <span class="block font-semibold text-ink">{{ name }}</span>
          <span class="block text-muted">{{ $t("app.about.version", { version: config.version }) }}</span>
        </span>
      </p>
      <p>
        <TextParts :text="name === 'Flawtrail' ? 'app.about.free' : 'app.about.freeAs'" :values="{ name }">
          <template #link="{ text }"><a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener noreferrer" class="text-accent underline underline-offset-2">{{ text }}</a></template>
        </TextParts>
      </p>
      <p v-if="!config.sourceUrl" class="text-muted">{{ $t("app.about.askForSource") }}</p>
    </div>
    <template v-if="config.sourceUrl" #footer>
      <Button as="a" :href="config.sourceUrl" target="_blank" rel="noopener noreferrer" variant="secondary" icon="code">{{ $t("app.about.source") }}</Button>
    </template>
  </Dialog>
</template>
