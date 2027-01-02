<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// A clock beside what nothing has confirmed for a long time. How long that is, an administrator decides.
defineProps<{ /** When it was confirmed last, where that isn't said already. */ at?: string }>();
</script>

<template>
  <span class="inline-flex items-center gap-1 text-xs whitespace-nowrap text-warning" :title="$t('inventory.asset.stale')"><Icon name="clock" :size="13" /><time v-if="at" :datetime="at">{{ timeAgo(at) }}</time><span class="sr-only">{{ $t("inventory.asset.stale") }}</span></span>
</template>
