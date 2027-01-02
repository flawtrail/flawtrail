<script setup lang="ts">
import { Button, Dialog } from "@flawtrail/ui";
import type { LeaveGuard } from "~/composables/useLeaveGuard";

const props = defineProps<{ guard: LeaveGuard }>();
const open = computed({ get: () => props.guard.open.value, set: (v) => (props.guard.open.value = v) });
</script>

<template>
  <Dialog v-model:open="open" :title="$t('inventory.settings.leave.title')" size="sm">
    <p class="text-sm text-ink-2">{{ $t("inventory.settings.leave.help") }}</p>
    <template #footer>
      <Button variant="ghost" class="mr-auto" @click="guard.settle('discard')">{{ $t("inventory.settings.leave.discard") }}</Button>
      <Button variant="ghost" @click="guard.settle('stay')">{{ $t("inventory.settings.leave.stay") }}</Button>
      <Button variant="primary" @click="guard.settle('save')">{{ $t("inventory.settings.leave.save") }}</Button>
    </template>
  </Dialog>
</template>
