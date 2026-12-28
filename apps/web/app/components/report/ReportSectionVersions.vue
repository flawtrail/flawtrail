<script setup lang="ts">
import { diffDocuments, type DiffRow, type DocNode } from "@flawtrail/core";
import { Button, Icon } from "@flawtrail/ui";
import type { AgentChange } from "~/utils/finding-types";

// What a section of the report said before an agent changed it, compared with what it says now.

const props = defineProps<{ section: { id: string; changedByAgent: AgentChange | null; content: DocNode | null }; canWrite: boolean }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ restored: []; read: [] }>();

const rowsSince = (before: Record<string, unknown>): DiffRow[] => diffDocuments((before.content as DocNode | null) ?? null, props.section.content);
</script>

<template>
  <VersionSheet v-model:open="open" :of="`/api/sections/${section.id}`" :since="section.changedByAgent?.since" :none="$t('findings.changes.noSectionVersions')" @restored="emit('restored')">
    <template #default="{ before, all }">
      <template v-for="rows in [rowsSince(before)]" :key="0">
        <p v-if="!all && rows.every((r) => r.kind === 'same')" class="flex items-center justify-center gap-2 py-10 text-sm text-muted"><Icon name="check" :size="15" />{{ $t("findings.changes.same") }}</p>
        <DocCompare v-else :rows="rows" :all="all" />
      </template>
    </template>
    <template v-if="canWrite && section.changedByAgent" #actions>
      <Button size="xs" variant="primary" icon="check" @click="emit('read')">{{ $t("findings.changes.markRead") }}</Button>
    </template>
  </VersionSheet>
</template>
