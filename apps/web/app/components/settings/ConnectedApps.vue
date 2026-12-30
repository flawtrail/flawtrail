<script setup lang="ts">
import type { InternalApi } from "nitropack/types";

// Apps that were let in by signing in, instead of with an API key: my own under
// Your account, everybody's under Agents and API keys.
type App = InternalApi["/api/account/connections"]["get"]["items"][number];

const props = defineProps<{
  apps: App[];
  /** Everybody's: says whose each one is. */
  everybody?: boolean;
  /** Where AI agents connect to. Null when the server doesn't know its own address. */
  address: string | null;
}>();
const emit = defineEmits<{ changed: [] }>();

const day = (iso: string) => formatDate(iso, { day: "numeric", month: "short", year: "numeric" });
const facts = (a: App) =>
  [
    a.address ?? $t("account.apps.onComputer"),
    a.path === "/api/mcp" ? $t("account.apps.overMcp") : $t("account.apps.overRest"),
    $t("account.apps.connected", { when: timeAgo(a.createdAt) }),
    a.lastUsedAt ? $t("account.apps.lastUsed", { when: timeAgo(a.lastUsedAt) }) : $t("account.apps.notUsed"),
    !a.endedAt && (a.expiresAt ? $t("account.apps.ends", { date: day(a.expiresAt) }) : $t("account.apps.noEnd")),
  ].filter(Boolean).join(", ");

const ending = ref<App | null>(null);
const endOpen = computed({ get: () => !!ending.value, set: (v) => !v && (ending.value = null) });
async function end() {
  const a = ending.value!;
  ending.value = null;
  await api(`/api/${props.everybody ? "agents" : "account"}/connections/${a.id}`, { method: "DELETE" });
  toast.success($t("account.apps.disconnected", { name: a.name }));
  emit("changed");
}

// It stays English: a command.
const command = computed(() => `claude mcp add --transport http flawtrail ${props.address}`);
</script>

<template>
  <ul v-if="apps.length" class="divide-y divide-line rounded-sm border border-line bg-panel" :aria-label="$t('account.apps.title')">
    <li v-for="a in apps" :key="a.id" class="flex items-start gap-3 px-4 py-3">
      <Icon name="plug" :size="16" class="mt-0.5 shrink-0 text-muted" />
      <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ink">
          {{ everybody ? $t("account.apps.of", { app: a.name, person: a.person.name }) : a.name }}
          <Badge v-if="a.endedAt" tone="danger">{{ $t("account.apps.ended") }}</Badge>
          <Badge v-else-if="!a.works" tone="warning">{{ $t("account.apps.stopped") }}</Badge>
          <Badge v-else-if="a.direct" tone="accent">{{ everybody ? $t("account.apps.inTheirName") : $t("account.apps.inYourName") }}</Badge>
          <Badge v-else :tone="a.scope === 'write' ? 'success' : 'muted'">{{ a.scope === "write" ? $t("account.apps.readAndSubmit") : $t("account.apps.readOnly") }}</Badge>
          <Badge v-if="!a.endedAt && a.works && a.report" tone="accent">{{ $t("account.apps.editsReport") }}</Badge>
          <Badge v-if="!a.endedAt && a.works && a.themes" tone="accent">{{ $t("account.apps.editsThemes") }}</Badge>
          <Badge v-if="!a.endedAt && a.works && a.inventory" tone="accent">{{ $t(`account.apps.inventory.${a.inventory}`) }}</Badge>
        </p>
        <p class="mt-0.5 text-xs text-muted">{{ facts(a) }}</p>
        <p v-if="a.endedAt" class="mt-1 text-xs text-danger">{{ $t("account.apps.endedAbout", { when: timeAgo(a.endedAt) }) }}</p>
        <p v-else-if="!a.works" class="mt-1 text-xs text-muted">{{ everybody ? $t("account.apps.stoppedTheirs") : $t("account.apps.stoppedYours") }}</p>
        <p v-else class="mt-1 text-xs text-muted">
          <template v-if="a.everywhere">{{ everybody ? $t("account.apps.reachesTheirs", { person: a.person.name, count: a.engagements.length + a.beyond }) : $t("account.apps.reachesYours", { count: a.engagements.length + a.beyond }) }}</template>
          <TextParts v-else-if="a.engagements.length" :text="a.beyond ? 'account.apps.reachesAndMore' : 'account.apps.reaches'" :values="{ count: a.beyond }">
            <template #engagements><template v-for="(e, i) in a.engagements" :key="e.id">{{ i ? ", " : "" }}<NuxtLink :to="`/engagements/${e.id}`" :title="e.title" class="text-ink-2 hover:underline">{{ e.code }}</NuxtLink></template></template>
          </TextParts>
          <template v-else-if="a.beyond">{{ $t("account.apps.reachesUnseen", { count: a.beyond }) }}</template>
          <template v-else>{{ $t("account.apps.reachesNone") }}</template>
          <template v-if="a.inventories">. {{ $t("settings.keys.reach.inventory", { whose: inventoriesInWords(a.inventories) }) }}</template>
        </p>
      </div>
      <Button v-if="!a.endedAt" size="xs" variant="ghost" :aria-label="$t('account.apps.endThis', { name: a.name })" @click="ending = a">{{ $t("account.apps.end") }}</Button>
    </li>
  </ul>
  <p v-else class="text-sm text-muted">{{ $t("account.apps.none") }}</p>

  <div v-if="address" class="text-sm text-ink-2">
    <p><TextParts text="account.apps.connectWith"><template #code><code class="font-mono text-xs">/mcp</code></template></TextParts></p>
    <div class="mt-1.5 flex items-center gap-1">
      <code tabindex="0" class="sk-input flex min-w-0 flex-1 items-center overflow-x-auto whitespace-nowrap font-mono text-xs select-all">{{ command }}</code>
      <Button variant="secondary" size="sm" icon="copy" @click="copyText(command, $t('account.apps.commandCopied'))">{{ $t("app.common.copy") }}</Button>
    </div>
    <!-- Agents and API keys has both at the top. -->
    <template v-if="!everybody">
      <p class="mt-1.5 text-xs text-muted"><TextParts text="account.apps.address"><template #code><code class="font-mono select-all [overflow-wrap:anywhere]">{{ address }}</code></template></TextParts></p>
      <p class="mt-1.5 text-xs text-muted"><TextParts text="account.apps.restAddress"><template #code><code class="font-mono select-all [overflow-wrap:anywhere]">{{ address.replace(/mcp$/, "v1") }}</code></template></TextParts></p>
    </template>
  </div>
  <p v-else class="text-sm text-muted">{{ $t("account.apps.noAddress") }}</p>

  <Dialog v-model:open="endOpen" :title="$t('account.apps.endTitle')" size="sm">
    <p class="text-sm text-ink-2">{{ everybody ? $t("account.apps.endTheirs", { app: ending?.name, person: ending?.person.name }) : $t("account.apps.endYours", { app: ending?.name }) }}</p>
    <template #footer>
      <Button variant="ghost" @click="ending = null">{{ $t("app.common.cancel") }}</Button>
      <Button variant="danger" @click="end">{{ $t("account.apps.end") }}</Button>
    </template>
  </Dialog>
</template>
