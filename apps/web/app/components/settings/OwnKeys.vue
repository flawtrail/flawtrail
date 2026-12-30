<script setup lang="ts">
import type { InternalApi } from "nitropack/types";

// API keys that people made for themselves: my own under Your account,
// everybody's under Agents and API keys.
type Key = InternalApi["/api/account/keys"]["get"]["items"][number];

const props = defineProps<{
  keys: Key[];
  /** Everybody's: says whose each one is. */
  everybody?: boolean;
}>();
const emit = defineEmits<{ changed: [] }>();

function reach(k: Key): string {
  if (k.reach === "owner") return props.everybody ? $t("settings.keys.reach.owner", { name: k.person.name }) : $t("settings.keys.reach.you");
  const where = formatList(k.engagements.map((e) => e.code));
  if (where) return $t(k.beyond ? "settings.keys.reach.someAndMore" : "settings.keys.reach.some", { where, count: k.beyond });
  return k.beyond ? $t("settings.keys.reach.unseen", { count: k.beyond }) : reachWithout(k.rights);
}

const revoking = ref<Key | null>(null);
const revokeOpen = computed({ get: () => !!revoking.value, set: (v) => !v && (revoking.value = null) });
async function revoke() {
  const k = revoking.value!;
  revoking.value = null;
  await api(props.everybody ? `/api/agents/tokens/${k.id}` : `/api/account/keys/${k.id}`, { method: "DELETE" });
  toast.success($t("settings.keys.isRevoked", { name: k.name }));
  emit("changed");
}
</script>

<template>
  <ul v-if="keys.length" class="divide-y divide-line rounded-sm border border-line bg-panel" :aria-label="$t('settings.keys.title')">
    <li v-for="k in keys" :key="k.id" class="flex items-start gap-3 px-4 py-3">
      <Icon name="key-round" :size="16" class="mt-0.5 shrink-0 text-muted" />
      <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
          {{ everybody ? $t("settings.keys.of", { key: k.name, person: k.person.name }) : k.name }}
          <span class="font-mono text-xs text-muted">{{ k.prefix }}…</span>
          <Badge v-if="!k.works" tone="warning">{{ $t("settings.keys.stopped") }}</Badge>
        </p>
        <p class="mt-0.5 text-sm text-ink-2">{{ $t("settings.keys.canDo", { what: rightsInWords(k.rights) }) }} <template v-if="k.works">{{ reach(k) }}. <template v-if="k.inventories">{{ $t("settings.keys.reach.inventory", { whose: inventoriesInWords(k.inventories) }) }}</template></template></p>
        <p class="mt-0.5 text-xs text-muted">{{ keyFacts(k) }}</p>
        <p v-if="!k.works" class="mt-1 text-xs text-muted">{{ everybody ? $t("settings.keys.stoppedTheirs") : $t("settings.keys.stoppedYours") }}</p>
      </div>
      <Button size="xs" variant="ghost" :aria-label="$t('settings.keys.revokeThis', { name: k.name })" @click="revoking = k">{{ $t("settings.keys.revoke") }}</Button>
    </li>
  </ul>
  <p v-else class="text-sm text-muted">{{ everybody ? $t("settings.keys.nobodyHas") : $t("settings.keys.none") }}</p>

  <Dialog v-model:open="revokeOpen" :title="$t('settings.keys.revokeTitle')" size="sm">
    <p class="text-sm text-ink-2">{{ everybody ? $t("settings.keys.revokeTheirs", { key: revoking?.name, person: revoking?.person.name }) : $t("settings.keys.revokeYours", { key: revoking?.name }) }}</p>
    <template #footer>
      <Button variant="ghost" @click="revoking = null">{{ $t("app.common.cancel") }}</Button>
      <Button variant="danger" @click="revoke">{{ $t("settings.keys.revoke") }}</Button>
    </template>
  </Dialog>
</template>
