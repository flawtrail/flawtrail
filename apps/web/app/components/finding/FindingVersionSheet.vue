<script setup lang="ts">
import type { FindingDetail } from "~/utils/finding-types";

// The earlier versions of a finding: saved every hour of editing, around what an agent
// changes, at QA approval, at release and before a restore.

defineProps<{ finding: FindingDetail; since?: number | null }>();
const open = defineModel<boolean>("open", { default: false });
defineEmits<{ restored: [] }>();
</script>

<template>
  <VersionSheet v-slot="{ before, all }" v-model:open="open" :of="`/api/findings/${finding.id}`" :since="since" :none="$t('findings.changes.noVersions')" @restored="$emit('restored')">
    <FindingCompare :before="before" :now="finding" :all="all" />
  </VersionSheet>
</template>
