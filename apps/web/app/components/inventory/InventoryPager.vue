<script setup lang="ts">
import { Button } from "@flawtrail/ui";

// Under a list that has more than one page.
const props = defineProps<{ page: number; per: number; total: number }>();
const emit = defineEmits<{ change: [page: number] }>();
const pages = computed(() => Math.max(1, Math.ceil(props.total / props.per)));
</script>

<template>
  <footer v-if="pages > 1" class="flex flex-wrap items-center justify-between gap-3 pt-3 text-sm text-muted">
    <p class="tabular-nums">{{ $t("inventory.list.range", { from: formatNumber((page - 1) * per + 1), to: formatNumber(Math.min(total, page * per)), total: formatNumber(total) }) }}</p>
    <div class="flex items-center gap-2">
      <Button size="sm" variant="ghost" square icon="chevron-left" :aria-label="$t('inventory.list.previous')" :disabled="page <= 1" @click="emit('change', page - 1)" />
      <Button size="sm" variant="ghost" square icon="chevron-right" :aria-label="$t('inventory.list.next')" :disabled="page >= pages" @click="emit('change', page + 1)" />
    </div>
  </footer>
</template>
