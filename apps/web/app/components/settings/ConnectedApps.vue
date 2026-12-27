<script setup lang="ts">
import type { InternalApi } from "nitropack/types";

// Apps that were let in by signing in, instead of with a token: my own under
// Your account, everybody's under Agents and tokens.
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
    a.address ?? "On a computer",
    a.path === "/api/mcp" ? "over MCP" : "over the REST API",
    `connected ${timeAgo(a.createdAt)}`,
    a.lastUsedAt ? `last used ${timeAgo(a.lastUsedAt)}` : "not used yet",
    !a.endedAt && (a.expiresAt ? `ends ${day(a.expiresAt)}` : "no end date"),
  ].filter(Boolean).join(", ");

const ending = ref<App | null>(null);
const endOpen = computed({ get: () => !!ending.value, set: (v) => !v && (ending.value = null) });
async function end() {
  const a = ending.value!;
  ending.value = null;
  await api(`/api/${props.everybody ? "agents" : "account"}/connections/${a.id}`, { method: "DELETE" });
  toast.success(`${a.name} is disconnected`);
  emit("changed");
}

const command = computed(() => `claude mcp add --transport http flawtrail ${props.address}`);
async function copy() {
  try {
    await navigator.clipboard.writeText(command.value);
    toast.success("Command copied");
  } catch {
    toast.error("Couldn't copy", { description: "Select the text and copy it by hand." });
  }
}
</script>

<template>
  <ul v-if="apps.length" class="divide-y divide-line rounded-sm border border-line bg-panel" aria-label="Connected apps">
    <li v-for="a in apps" :key="a.id" class="flex items-start gap-3 px-4 py-3">
      <Icon name="plug" :size="16" class="mt-0.5 shrink-0 text-muted" />
      <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ink">
          {{ a.name }}<template v-if="everybody">, for {{ a.person.name }}</template>
          <Badge v-if="a.endedAt" tone="danger">Ended</Badge>
          <Badge v-else-if="!a.works" tone="warning">Stopped</Badge>
          <Badge v-else-if="a.direct" tone="accent">{{ everybody ? "Writes in their name" : "Writes in your name" }}</Badge>
          <Badge v-else :tone="a.scope === 'write' ? 'success' : 'muted'">{{ a.scope === "write" ? "Read and submit" : "Read only" }}</Badge>
        </p>
        <p class="mt-0.5 text-xs text-muted">{{ facts(a) }}</p>
        <p v-if="a.endedAt" class="mt-1 text-xs text-danger">Ended {{ timeAgo(a.endedAt) }}, because an old token of it was used again. Somebody may have copied it. Connect the app again if you still use it.</p>
        <p v-else-if="!a.works" class="mt-1 text-xs text-muted">{{ everybody ? "This person may no longer connect apps, or its agent is switched off." : "You may no longer connect apps, or an administrator switched it off." }}</p>
        <p v-else class="mt-1 text-xs text-muted">
          <template v-if="a.everywhere">Reaches every engagement {{ everybody ? a.person.name : "you" }} can write in, {{ a.engagements.length + a.beyond }} now</template>
          <template v-else-if="a.engagements.length">Reaches <template v-for="(e, i) in a.engagements" :key="e.id">{{ i ? ", " : "" }}<NuxtLink :to="`/engagements/${e.id}`" :title="e.title" class="text-ink-2 hover:underline">{{ e.code }}</NuxtLink></template><template v-if="a.beyond"> and {{ a.beyond }} that you can't open</template></template>
          <template v-else-if="a.beyond">Reaches {{ plural(a.beyond, "engagement") }} that you can't open</template>
          <template v-else>Reaches no engagement any more</template>
        </p>
      </div>
      <Button v-if="!a.endedAt" size="xs" variant="ghost" :aria-label="`End ${a.name}`" @click="ending = a">End</Button>
    </li>
  </ul>
  <p v-else class="text-sm text-muted">No app is connected.</p>

  <div v-if="address" class="text-sm text-ink-2">
    <p>To connect Claude Code, run this and then choose flawtrail under <code class="font-mono text-xs">/mcp</code>:</p>
    <div class="mt-1.5 flex items-center gap-1">
      <code class="sk-input flex min-w-0 flex-1 items-center overflow-x-auto whitespace-nowrap font-mono text-xs select-all">{{ command }}</code>
      <Button variant="secondary" size="sm" icon="copy" @click="copy">Copy</Button>
    </div>
    <p class="mt-1.5 text-xs text-muted">Other AI agents ask for the address: <code class="font-mono select-all [overflow-wrap:anywhere]">{{ address }}</code></p>
    <p class="mt-1.5 text-xs text-muted">A tool you work in yourself, such as an extension for Burp, connects to the REST API: <code class="font-mono select-all [overflow-wrap:anywhere]">{{ address.replace(/mcp$/, "v1") }}</code></p>
  </div>
  <p v-else class="text-sm text-muted">Apps can't sign in here yet. An administrator must set NUXT_PUBLIC_ORIGIN to the app's public address.</p>

  <Dialog v-model:open="endOpen" title="End the connection" size="sm">
    <p class="text-sm text-ink-2">Disconnect {{ ending?.name }}<template v-if="everybody"> of {{ ending?.person.name }}</template>? It stops working at once. What it submitted stays.</p>
    <template #footer>
      <Button variant="ghost" @click="ending = null">Cancel</Button>
      <Button variant="danger" @click="end">End the connection</Button>
    </template>
  </Dialog>
</template>
