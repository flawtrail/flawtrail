<script setup lang="ts">
import { EmptyState } from "@flawtrail/ui";
defineProps<{ asset: AssetDetail }>();
defineEmits<{ changed: [] }>();
</script>

<template>
  <EmptyState icon="image" :title="$t('inventory.images.none')" :description="$t('inventory.images.noneHelp')" />
</template>
