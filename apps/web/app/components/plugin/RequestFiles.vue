<script setup lang="ts">
import { Button, Icon } from "@flawtrail/ui";
import type { ToRead } from "~/composables/useRequests";

// Pictures and files that no program can send for them. Each one is there to
// copy or save, and to look at first: it leaves Flawtrail.

defineProps<{ files: ToRead["files"] }>();
</script>

<template>
  <section>
    <h3 class="text-sm font-medium text-ink">{{ $t("plugins.files.addThem", { count: files.length }) }}</h3>
    <ul class="mt-1.5 divide-y divide-line rounded-sm border border-line">
      <li v-for="f in files" :key="f.id" class="flex items-center gap-3 p-2">
        <a :href="findingAssetUrl(f.assetId)" target="_blank" rel="noopener" :aria-label="$t('plugins.files.open', { name: f.name })" class="grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded-sm border border-line bg-sunken">
          <img v-if="f.kind === 'image'" :src="findingAssetUrl(f.assetId)" alt="" loading="lazy" class="size-full object-cover object-top" />
          <Icon v-else name="paperclip" :size="16" class="text-muted" />
        </a>
        <span class="line-clamp-2 min-w-0 flex-1 text-sm text-ink-2 [overflow-wrap:anywhere]">{{ f.name }}</span>
        <Button v-if="f.kind === 'image'" size="xs" variant="ghost" icon="copy" :aria-label="$t('plugins.files.copy', { name: f.name })" @click="copyPicture(findingAssetUrl(f.assetId))">{{ $t("app.common.copy") }}</Button>
        <Button size="xs" variant="ghost" icon="download" :aria-label="$t('plugins.files.save', { name: f.name })" @click="downloadFile(`${findingAssetUrl(f.assetId)}?download=1`)">{{ $t("app.common.save") }}</Button>
      </li>
    </ul>
  </section>
</template>
