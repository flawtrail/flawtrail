<script setup lang="ts">
import { ALL_TOOL_LEVELS, TOOL_LEVELS } from "@flawtrail/plugin-kit/levels";
import { Icon } from "@flawtrail/ui";

// What a plugin may do and where its data can go, in the words people decide
// on. `fresh` marks what an update asks for on top of the version in use.
const props = defineProps<{ about: PluginAsks; fresh?: PluginAbout["fresh"] | null }>();
/** Its screen can read, and a browser looks up any name a page asks for. */
const leaky = computed(() => props.about.screens && props.about.permissions.some((p) => !p.key.startsWith("write:")));
const isNew = (kind: "permissions" | "hosts" | "tools", v: string) => (props.fresh?.[kind] as string[] | undefined)?.includes(v) ?? false;
/** "15m" → "Every 15 minutes", "1h" → "Every hour". */
const often = (every: string) => {
  const unit = { m: "minute", h: "hour", d: "day" }[every.at(-1) as "m" | "h" | "d"];
  const n = parseInt(every, 10);
  return n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
};
const LEVEL_ICON = { read: "eye", write: "pencil-line", ask: "hand" };
const tools = computed(() => ALL_TOOL_LEVELS.map((level) => ({ level, ...TOOL_LEVELS[level], icon: LEVEL_ICON[level], tools: props.about.tools.filter((t) => t.level === level) })).filter((g) => g.tools.length));
const runs = computed(() => [
  ...(props.about.events.length ? [`When this happens: ${props.about.events.join(", ").toLowerCase()}`] : []),
  ...props.about.schedules.map((s) => `${often(s.every)}: ${s.label.charAt(0).toLowerCase()}${s.label.slice(1)}`),
  ...(props.about.hooks.length ? [`When another system calls it: ${props.about.hooks.join(", ")}`] : []),
]);
</script>

<template>
  <div class="flex flex-col gap-5 text-sm">
    <section>
      <h3 class="mb-1.5 font-semibold text-ink">Permissions</h3>
      <ul v-if="about.permissions.length" class="flex flex-col gap-1.5">
        <li v-for="p in about.permissions" :key="p.key" class="flex gap-2 text-ink-2">
          <Icon :name="p.key.startsWith('write:') ? 'pencil-line' : 'eye'" :size="15" class="mt-0.5 shrink-0 text-muted" />
          <span>{{ p.label }} <Badge v-if="isNew('permissions', p.key)" tone="warning" class="ml-1">New</Badge></span>
        </li>
      </ul>
      <p v-else class="text-muted">None. It can't read findings, reports or people.</p>
    </section>
    <section v-if="tools.length" class="@container">
      <h3 class="mb-1.5 font-semibold text-ink">AI agents can use it to</h3>
      <div v-for="g in tools" :key="g.level" class="mb-3 flex gap-2">
        <Icon :name="g.icon" :size="15" class="mt-0.5 shrink-0 text-muted" />
        <div class="min-w-0 flex-1">
          <p class="text-muted"><span class="font-medium text-ink">{{ g.label }}</span>, {{ g.where }}</p>
          <dl class="mt-1.5 grid gap-y-2.5 @md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @md:gap-x-4 @md:gap-y-1.5">
            <div v-for="t in g.tools" :key="t.key" class="@md:col-span-2 @md:grid @md:grid-cols-subgrid">
              <dt class="font-mono text-xs leading-5 text-ink [overflow-wrap:anywhere]">{{ t.name }}</dt>
              <dd class="text-ink-2" :title="t.description">{{ t.title }} <Badge v-if="isNew('tools', t.key)" tone="warning" class="ml-1">New</Badge></dd>
            </div>
          </dl>
        </div>
      </div>
      <p v-if="tools.at(-1)!.level === 'ask'" class="text-xs text-muted">Actions marked “Ask first” wait until a person approves them.</p>
    </section>
    <section>
      <h3 class="mb-1.5 font-semibold text-ink">Connects to</h3>
      <ul v-if="about.hosts.length" class="flex flex-col gap-1.5">
        <li v-for="h in about.hosts" :key="h" class="flex gap-2 text-ink-2 [overflow-wrap:anywhere]">
          <Icon name="globe" :size="15" class="mt-0.5 shrink-0 text-muted" />
          <span>{{ hostWords(h, about.settings) }} <Badge v-if="isNew('hosts', h)" tone="warning" class="ml-1">New</Badge></span>
        </li>
      </ul>
      <p v-else-if="leaky" class="text-muted">No systems are listed. But the plugin has its own page, which runs in the browser, so a malicious plugin could still send out what it reads.</p>
      <p v-else class="text-muted">No other systems. The data it reads stays in Flawtrail.</p>
      <p v-if="about.secrets.length" class="mt-2 text-xs text-muted">Flawtrail keeps {{ about.secrets.map((s) => `“${s.label}”`).join(" and ") }} for it. The plugin can use {{ about.secrets.length === 1 ? "it" : "them" }} but never sees {{ about.secrets.length === 1 ? "it" : "them" }}.</p>
    </section>
    <section v-if="about.keys.length">
      <h3 class="mb-1.5 font-semibold text-ink">Encryption</h3>
      <p class="flex gap-2 text-ink-2">
        <Icon name="key-round" :size="15" class="mt-0.5 shrink-0 text-muted" />
        <span>Flawtrail makes and keeps private keys for it. The plugin can encrypt, decrypt and sign with them but never sees them.</span>
      </p>
    </section>
    <section v-if="runs.length">
      <h3 class="mb-1.5 font-semibold text-ink">Runs automatically</h3>
      <ul class="flex flex-col gap-1 text-ink-2"><li v-for="r in runs" :key="r">{{ r }}</li></ul>
    </section>
    <section v-if="about.adds.length">
      <h3 class="mb-1.5 font-semibold text-ink">Adds</h3>
      <ul class="flex flex-col gap-1 text-ink-2"><li v-for="a in about.adds" :key="a">{{ a }}</li></ul>
    </section>
  </div>
</template>
