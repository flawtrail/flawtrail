<script setup lang="ts">
import { ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD } from "@flawtrail/core/inventory";
import { Icon } from "@flawtrail/ui";

// Under a target in scope: what the team took over from the inventory about it, in one line. Opens the whole of it.
const props = defineProps<{ about: string; fields: ScopeKept[] }>();
defineEmits<{ open: [] }>();
/** What says most about it. The rest is there when it is opened. */
const FIRST = [OWNER_FIELD, ENVIRONMENT_FIELD, "exposure", "system", TEAM_FIELD, "hostname", "tags"];
const shown = computed(() => FIRST.flatMap((f) => props.fields.find((x) => x.field === f) ?? []).slice(0, 3));
const more = computed(() => props.fields.length - shown.value.length);
const news = computed(() => props.fields.some((f) => f.news));
</script>

<template>
  <button type="button" class="mt-1 flex w-0 min-w-full items-start gap-2 rounded-sm text-left text-xs text-muted hover:text-ink pointer-coarse:min-h-8" :aria-label="$t(news ? 'inventory.scope.openNews' : 'inventory.scope.open', { target: about })" @click="$emit('open')">
    <Icon name="network" :size="13" class="mt-0.5 shrink-0" />
    <span class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
      <span v-for="f in shown" :key="f.field" class="min-w-0 [overflow-wrap:anywhere]">{{ scopeText(f) }}</span>
      <span v-if="more > 0">{{ $t(shown.length ? "inventory.scope.more" : "inventory.scope.details", { count: more }) }}</span>
      <span v-if="news" class="inline-flex items-center gap-1 font-medium text-info"><Icon name="refresh-cw" :size="12" />{{ $t("inventory.scope.updates") }}</span>
    </span>
  </button>
</template>
