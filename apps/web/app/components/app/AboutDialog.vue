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
  <Dialog v-model:open="open" :title="`About ${name}`" size="sm">
    <div class="flex flex-col gap-3 text-sm text-ink-2">
      <p class="flex items-center gap-3">
        <ProductMark :size="44" />
        <span>
          <span class="block font-semibold text-ink">{{ name }}</span>
          <span class="block text-muted">Version {{ config.version }}</span>
        </span>
      </p>
      <p>
        {{ name === "Flawtrail" ? "Flawtrail" : `${name} runs on Flawtrail, which` }} is free software under the
        <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener noreferrer" class="text-accent underline underline-offset-2">GNU Affero General Public License, version 3</a>.
        You may use, study, share and change it.
      </p>
      <p v-if="!config.sourceUrl" class="text-muted">Whoever runs it here can give you the source code.</p>
    </div>
    <template v-if="config.sourceUrl" #footer>
      <Button as="a" :href="config.sourceUrl" target="_blank" rel="noopener noreferrer" variant="secondary" icon="code">Source code</Button>
    </template>
  </Dialog>
</template>
