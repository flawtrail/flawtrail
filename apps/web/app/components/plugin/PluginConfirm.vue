<script setup lang="ts">
import { Button, Dialog } from "@flawtrail/ui";

// Asks before a plugin's button does something it wants a yes for. One for
// the whole app, in the layout.
const open = computed({ get: () => !!pluginToConfirm.value, set: (v) => !v && (pluginToConfirm.value = null) });
function go() {
  const press = pluginToConfirm.value!;
  pluginToConfirm.value = null;
  void runPress(press);
}
</script>

<template>
  <Dialog v-model:open="open" size="sm" :title="pluginToConfirm?.action.label">
    <p class="text-sm text-ink-2">{{ pluginToConfirm?.action.confirm }}</p>
    <p v-if="pluginToConfirm" :class="['mt-2 text-xs [overflow-wrap:anywhere]', pluginToConfirm.plugin.repository ? 'text-danger' : 'text-muted']">From {{ pluginOrigin(pluginToConfirm.plugin) }}.</p>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" @click="go">{{ pluginToConfirm?.action.label }}</Button>
    </template>
  </Dialog>
</template>
