<script setup lang="ts">
import type { ThemeTokens } from "@flawtrail/core";
import { Button, Dialog } from "@flawtrail/ui";

// An agent changed the draft, or made the theme, and nobody published it yet: who, when, what changed and a way back.
const props = defineProps<{
  themeId: string;
  change: ThemeAgentChange;
  /** What it changed is on the screen. */
  viewing?: boolean;
  /** The draft has mistakes, so there are no pages to compare. */
  broken?: boolean;
  disabled?: boolean;
  /** Saves what is on the screen, and says which draft that is. Null when that failed. */
  before: () => Promise<string | null>;
}>();
const emit = defineEmits<{ view: [before: ThemeTokens]; undone: []; conflict: [] }>();

async function view() {
  emit("view", (await api<{ before: ThemeTokens }>(`/api/themes/${props.themeId}/agent-change`)).before);
}

const asking = ref(false);
async function undo() {
  const revision = await props.before();
  if (!revision) return;
  try {
    await api(`/api/themes/${props.themeId}/agent-change`, { method: "DELETE", body: { revision }, quiet: true });
    emit("undone");
  } catch (e) {
    if (isChangedError(e)) emit("conflict");
    else throw e;
  } finally {
    asking.value = false;
  }
}
</script>

<template>
  <ThemeNotice icon="bot">
    <span :title="fullDate(change.at)">{{ change.added ? addedBy(change) : changedBy(change) }}.</span> {{ $t(change.added ? "themes.agent.addedAbout" : "themes.agent.changedAbout") }}
    <template v-if="!change.added" #action>
      <Button v-if="!viewing" size="xs" variant="secondary" :disabled="disabled || broken" @click="view">{{ $t("findings.changes.view") }}</Button>
      <Button size="xs" variant="ghost" :disabled="disabled" @click="change.touched ? (asking = true) : undo()">{{ $t("themes.agent.undo") }}</Button>
    </template>
  </ThemeNotice>
  <Dialog v-model:open="asking" :title="$t('themes.agent.undoTitle')" size="sm">
    <p class="text-sm text-ink-2">{{ $t("themes.agent.undoAbout") }}</p>
    <template #footer>
      <Button variant="ghost" @click="asking = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="danger" @click="undo">{{ $t("themes.agent.undo") }}</Button>
    </template>
  </Dialog>
</template>
